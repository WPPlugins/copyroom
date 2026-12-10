<?php
// Copyroom editor server code. Forked on 2026-11-29 from the WP Warden care-plan editor; this repo is now its only home.
/**
 * Text mode for Elementor pages in the Copyroom editor.
 *
 * Reads the text settings of an Elementor page (headings, text, buttons, list items and similar)
 * as a flat list of fields and writes changed text back into _elementor_data. Nothing else in the
 * page data is touched: the JSON is decoded without converting objects to arrays (so "{}" and "[]"
 * stay distinct), only the targeted string leaves are replaced, and the result is encoded the way
 * Elementor encodes it. Saving never goes through Elementor's Document::save, which rebuilds the
 * tree through the widget manager and drops widgets of plugins that are not active.
 *
 * Field ids
 *   "<element_id>:<setting>"                         a string setting
 *   "<element_id>:<setting>:alt"                     alt text of a URL-only image setting
 *   "<element_id>:<setting>:<item _id|#index>:<key>" a repeater item (accordion item, list item)
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Copyroom_Elementor_Text {

    const META_DATA  = '_elementor_data';
    const META_PREV  = '_copyroom_prev_elementor_data';
    const LOCK_WAIT  = 5; // Seconds to wait for another save of the same page.
    const MAX_VALUES = 2097152;

    /**
     * widgetType => list of [ setting, rule, label, repeater item key? ].
     * rule: 'rich' (always HTML), 'auto' (plain text unless the stored value holds markup), 'alt'.
     */
    const REGISTRY = array(
        'heading'          => array( array( 'title', 'auto', 'Heading' ) ),
        'text-editor'      => array( array( 'editor', 'rich', 'Text' ) ),
        'button'           => array( array( 'text', 'auto', 'Button text' ) ),
        'image'            => array( array( 'image', 'alt', 'Image alt text' ) ),
        'icon-box'         => array( array( 'title_text', 'auto', 'Icon box title' ), array( 'description_text', 'auto', 'Icon box description' ) ),
        'image-box'        => array( array( 'image', 'alt', 'Image box alt text' ), array( 'title_text', 'auto', 'Image box title' ), array( 'description_text', 'auto', 'Image box description' ) ),
        'icon-list'        => array( array( 'icon_list', 'auto', 'List item', 'text' ) ),
        'nested-accordion' => array( array( 'items', 'auto', 'Accordion item title', 'item_title' ) ),
        'nested-tabs'      => array( array( 'tabs', 'auto', 'Tab title', 'tab_title' ) ),
        'testimonial'      => array( array( 'testimonial_content', 'auto', 'Testimonial' ), array( 'testimonial_name', 'auto', 'Testimonial name' ), array( 'testimonial_job', 'auto', 'Testimonial title' ) ),
    );

    /** Repeater items of these widgets own the child container at the same index. */
    const ITEM_WIDGETS = array(
        'nested-accordion' => array( 'items', 'item_title' ),
        'nested-tabs'      => array( 'tabs', 'tab_title' ),
    );

    /** Widgets whose content is code rather than text. */
    const CODE_WIDGETS = array( 'html', 'shortcode', 'code-highlight', 'wp-widget-custom_html' );

    /** Readable names for widgets the text mode skips, for the skipped list. */
    const WIDGET_NAMES = array(
        'form'              => 'Form',
        'login'             => 'Login form',
        'nav-menu'          => 'Menu',
        'theme-site-logo'   => 'Site logo',
        'site-logo'         => 'Site logo',
        'theme-site-title'  => 'Site title',
        'theme-post-title'  => 'Post title',
        'theme-post-content' => 'Post content',
        'html'              => 'HTML code',
        'shortcode'         => 'Shortcode',
        'image-carousel'    => 'Image carousel',
        'image-gallery'     => 'Gallery',
        'gallery'           => 'Gallery',
        'video'             => 'Video',
        'google_maps'       => 'Map',
        'social-icons'      => 'Social icons',
        'icon'              => 'Icon',
        'spacer'            => 'Spacer',
        'divider'           => 'Divider',
        'accordion'         => 'Accordion',
        'toggle'            => 'Toggle',
        'tabs'              => 'Tabs',
        'counter'           => 'Counter',
        'progress'          => 'Progress bar',
        'star-rating'       => 'Star rating',
        'posts'             => 'Posts',
        'slides'            => 'Slides',
        'template'          => 'Template',
        'global'            => 'Global widget',
    );

    /**
     * Character references a browser decodes without a closing semicolon. A literal "&" in front of
     * one of these is stored as "&amp;" so the page shows exactly what was typed.
     */
    const LEGACY_REFS = 'AElig|AMP|Aacute|Acirc|Agrave|Aring|Atilde|Auml|COPY|Ccedil|ETH|Eacute|Ecirc|Egrave|Euml|GT|Iacute|Icirc|Igrave|Iuml|LT|Ntilde|Oacute|Ocirc|Ograve|Oslash|Otilde|Ouml|QUOT|REG|THORN|Uacute|Ucirc|Ugrave|Uuml|Yacute|aacute|acirc|acute|aelig|agrave|amp|aring|atilde|auml|brvbar|ccedil|cedil|cent|copy|curren|deg|divide|eacute|ecirc|egrave|eth|euml|frac12|frac14|frac34|gt|iacute|icirc|iexcl|igrave|iquest|iuml|laquo|lt|macr|micro|middot|nbsp|not|ntilde|oacute|ocirc|ograve|ordf|ordm|oslash|otilde|ouml|para|plusmn|pound|quot|raquo|reg|sect|shy|sup1|sup2|sup3|szlig|thorn|times|uacute|ucirc|ugrave|uml|uuml|yacute|yen|yuml';

    public function init() {
        // Front-end preview of unsaved text (see Copyroom_Editor_API::preview()).
        add_filter( 'get_post_metadata', array( $this, 'preview_meta' ), 10, 4 );
        add_filter( 'pre_option_elementor_element_cache_ttl', array( $this, 'preview_no_element_cache' ) );
    }

    // ------------------------------------------------------------------ state

    /** Elementor is loaded in this request. Without it nothing is written. */
    public static function is_active() {
        return did_action( 'elementor/loaded' ) && class_exists( '\Elementor\Plugin' );
    }

    public static function is_elementor_post( $post_id ) {
        return 'builder' === get_post_meta( $post_id, '_elementor_edit_mode', true );
    }

    /** The owner switched Elementor text mode off in Copyroom > Settings: the routes refuse, whatever the editor screen shows. */
    private static function switched_off() {
        $settings = class_exists( 'Copyroom_Settings' ) ? Copyroom_Settings::get() : array( 'elementor_text' => 1 );
        if ( ! empty( $settings['elementor_text'] ) ) {
            return null;
        }
        return new WP_Error( 'elementor_text_off', 'Editing Elementor pages as text is switched off on this site. An administrator can turn it on in Copyroom > Settings.', array( 'status' => 403 ) );
    }

    /** Whether the text mode routes can open this post for the current user. */
    public static function can_open( $post ) {
        if ( ! self::is_active() || ! self::is_elementor_post( $post->ID ) ) {
            return false;
        }
        return ! is_wp_error( self::can_edit( $post ) );
    }

    private static function can_edit( $post ) {
        if ( ! current_user_can( 'edit_post', $post->ID ) ) {
            return new WP_Error( 'editor_forbidden', 'This WordPress account cannot edit this page.', array( 'status' => 403 ) );
        }
        if ( class_exists( '\Elementor\User' ) && ! \Elementor\User::is_current_user_can_edit( $post->ID ) ) {
            return new WP_Error( 'editor_forbidden', 'Elementor does not allow this WordPress account to edit this page.', array( 'status' => 403 ) );
        }
        return true;
    }

    /**
     * The stored _elementor_data row, read from the database rather than the object cache so the
     * version check compares against what is really stored.
     *
     * @return array|WP_Error [ meta_id, raw ]
     */
    private static function read_row( $post_id ) {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- must bypass the object cache for the compare-and-swap.
        $row = $wpdb->get_row( $wpdb->prepare( "SELECT meta_id, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = %s ORDER BY meta_id ASC LIMIT 1", $post_id, self::META_DATA ) );
        if ( ! $row || ! is_string( $row->meta_value ) || '' === $row->meta_value ) {
            return new WP_Error( 'elementor_empty', 'This page has no Elementor content yet. Open it in Elementor first.', array( 'status' => 422 ) );
        }
        if ( is_serialized( $row->meta_value ) ) {
            return new WP_Error( 'elementor_unparseable', 'The Elementor data of this page is in an old format. Open and update it in Elementor first.', array( 'status' => 422 ) );
        }
        return array( (int) $row->meta_id, $row->meta_value );
    }

    private static function decode( $raw ) {
        $tree = json_decode( $raw );
        if ( JSON_ERROR_NONE !== json_last_error() || ! is_array( $tree ) ) {
            return new WP_Error( 'elementor_unparseable', 'The Elementor data of this page is damaged. Open it in Elementor to repair it.', array( 'status' => 422 ) );
        }
        return $tree;
    }

    /** Someone has the page open in WordPress or Elementor, the current user included. */
    private static function is_locked( $post_id ) {
        $lock = explode( ':', (string) get_post_meta( $post_id, '_edit_lock', true ) );
        $time = isset( $lock[0] ) ? (int) $lock[0] : 0;
        $user = isset( $lock[1] ) ? (int) $lock[1] : 0;
        // Same window as wp_check_post_lock(), which itself ignores the current user: here the same
        // WordPress account may have Elementor open in another tab, so any holder counts.
        $window = apply_filters( 'wp_check_post_lock_window', 150 ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- a WordPress core hook, called on purpose.
        return $time && $user && $time > time() - $window;
    }

    /**
     * An Elementor autosave newer than the page, from any user. Same query as Elementor's
     * Utils::get_post_autosave(): its editor opens such an autosave instead of the page, and its
     * Publish would then overwrite text saved here.
     */
    private static function has_autosave( $post ) {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- mirrors Elementor's own uncached lookup.
        $id = $wpdb->get_var( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_parent = %d AND post_name LIKE %s AND post_modified_gmt > %s AND post_type = 'revision' LIMIT 1", $post->ID, $wpdb->esc_like( $post->ID . '-autosave' ) . '%', $post->post_modified_gmt ) );
        return (bool) $id;
    }

    /** Reasons the page cannot be saved from text mode right now. */
    public static function blockers( $post ) {
        $out = array();
        if ( ! self::is_active() ) {
            $out[] = 'inactive';
        }
        if ( self::has_autosave( $post ) ) {
            $out[] = 'autosave';
        }
        if ( self::is_locked( $post->ID ) ) {
            $out[] = 'locked';
        }
        return $out;
    }

    private static function blocker_error( $post ) {
        if ( ! self::is_active() ) {
            return new WP_Error( 'elementor_inactive', 'Elementor is not active on this site, so Elementor pages cannot be saved.', array( 'status' => 409 ) );
        }
        if ( self::has_autosave( $post ) ) {
            return new WP_Error( 'elementor_autosave', 'This page has unpublished changes in Elementor. Publish or discard them in Elementor first.', array( 'status' => 409 ) );
        }
        if ( self::is_locked( $post->ID ) ) {
            return new WP_Error( 'elementor_locked', 'This page is open in Elementor or WordPress right now. Close it there and try again.', array( 'status' => 409 ) );
        }
        return null;
    }

    // ------------------------------------------------------------------ read

    /**
     * Text fields of the page for GET /editor/elementor/{id}.
     *
     * @return array|WP_Error
     */
    public static function read( $post ) {
        $off = self::switched_off();
        if ( $off ) {
            return $off;
        }
        if ( ! self::is_elementor_post( $post->ID ) ) {
            return new WP_Error( 'elementor_not_builder', 'This page is not built with Elementor.', array( 'status' => 400 ) );
        }
        $perm = self::can_edit( $post );
        if ( is_wp_error( $perm ) ) {
            return $perm;
        }
        $row = self::read_row( $post->ID );
        if ( is_wp_error( $row ) ) {
            return $row;
        }
        $tree = self::decode( $row[1] );
        if ( is_wp_error( $tree ) ) {
            return $tree;
        }
        list( $fields, $skipped ) = self::index( $tree );
        $obj = get_post_type_object( $post->post_type );
        return array(
            'id'                => (int) $post->ID,
            'type'              => $post->post_type,
            'title'             => $post->post_title,
            'status'            => $post->post_status,
            'date_gmt'          => $post->post_date_gmt,
            'modified_gmt'      => $post->post_modified_gmt,
            'link'              => get_permalink( $post ),
            'can_publish'       => current_user_can( $obj->cap->publish_posts ),
            'version'           => md5( $row[1] ),
            'elementor_version' => defined( 'ELEMENTOR_VERSION' ) ? ELEMENTOR_VERSION : null,
            'fields'            => array_values( array_map( array( __CLASS__, 'public_field' ), $fields ) ),
            'skipped'           => $skipped,
            'blockers'          => self::blockers( $post ),
        );
    }

    private static function public_field( $f ) {
        unset( $f['ref'], $f['stored'] );
        return $f;
    }

    /**
     * All fields keyed by id (document order) plus the skipped list. A field id that occurs more
     * than once in the tree (also when the other copy is skipped, e.g. dynamic) cannot be addressed
     * safely, so every copy is locked.
     */
    private static function index( $tree ) {
        $fields  = array();
        $skipped = array();
        self::walk( $tree, array(), null, true, $fields, $skipped );
        $counts = array_count_values( array_merge( wp_list_pluck( $fields, 'id' ), wp_list_pluck( wp_list_filter( $skipped, array( 'reason' => 'dynamic_tag' ) ), 'field_id' ) ) );
        $out    = array();
        foreach ( $fields as $f ) {
            if ( $counts[ $f['id'] ] > 1 ) {
                $f['locked'] = 'duplicate_id';
                $out[ $f['id'] . '#' . count( $out ) ] = $f;
                continue;
            }
            $out[ $f['id'] ] = $f;
        }
        return array( $out, $skipped );
    }

    /** Lookup by field id. Duplicates sit under suffixed keys, so search by value; they are locked. */
    private static function field_by_id( $fields, $id ) {
        if ( isset( $fields[ $id ] ) ) {
            return $fields[ $id ];
        }
        foreach ( $fields as $f ) {
            if ( $f['id'] === $id ) {
                return $f;
            }
        }
        return null;
    }

    /** Depth-first in document order. $group is the section or accordion/tab item a field belongs to. */
    private static function walk( $elements, $path, $group, $top, &$fields, &$skipped ) {
        foreach ( $elements as $i => $el ) {
            if ( ! is_object( $el ) ) {
                continue;
            }
            $el_path = array_merge( $path, array( $i ) );
            $id      = isset( $el->id ) ? (string) $el->id : '';
            $g       = $top ? array( 'id' => $id, 'kind' => 'section', 'index' => $i + 1, 'label' => self::section_title( $el ) ) : $group;
            self::collect( $el, $el_path, $g, $fields, $skipped );
            if ( isset( $el->elements ) && is_array( $el->elements ) ) {
                $widget = isset( $el->widgetType ) ? (string) $el->widgetType : '';
                if ( isset( self::ITEM_WIDGETS[ $widget ] ) ) {
                    foreach ( $el->elements as $n => $child ) {
                        self::walk( array( $n => $child ), array_merge( $el_path, array( 'elements' ) ), self::item_group( $el, $n ), false, $fields, $skipped );
                    }
                } else {
                    self::walk( $el->elements, array_merge( $el_path, array( 'elements' ) ), $g, false, $fields, $skipped );
                }
            }
        }
    }

    /** The name given to a section in Elementor's Navigator, or '' (the editor then numbers it in the writer's language). */
    private static function section_title( $el ) {
        $t = ( isset( $el->settings ) && is_object( $el->settings ) && isset( $el->settings->_title ) && is_string( $el->settings->_title ) ) ? $el->settings->_title : '';
        return trim( self::to_text( $t ) );
    }

    /** Group for item $n of a nested accordion/tabs widget: its child container, titled by the item. */
    private static function item_group( $el, $n ) {
        list( $key, $sub ) = self::ITEM_WIDGETS[ (string) $el->widgetType ];
        $items = ( isset( $el->settings ) && is_object( $el->settings ) && isset( $el->settings->$key ) && is_array( $el->settings->$key ) ) ? $el->settings->$key : array();
        $title = ( isset( $items[ $n ] ) && is_object( $items[ $n ] ) && isset( $items[ $n ]->$sub ) && is_string( $items[ $n ]->$sub ) ) ? self::to_text( $items[ $n ]->$sub ) : '';
        $child = ( isset( $el->elements[ $n ] ) && is_object( $el->elements[ $n ] ) && isset( $el->elements[ $n ]->id ) ) ? (string) $el->elements[ $n ]->id : (string) $el->id . '#' . $n;
        return array( 'id' => $child, 'kind' => 'item', 'index' => (int) $n + 1, 'label' => $title );
    }

    private static function widget_label( $widget ) {
        if ( isset( self::WIDGET_NAMES[ $widget ] ) ) {
            return self::WIDGET_NAMES[ $widget ];
        }
        return ucfirst( trim( str_replace( array( '-', '_' ), ' ', preg_replace( '/^(theme|wp-widget)-/', '', $widget ) ) ) );
    }

    private static function skip( &$skipped, $group, $id, $widget, $reason, $extra = array() ) {
        $skipped[] = array_merge(
            array(
                'element_id' => $id,
                'widget'     => $widget,
                'reason'     => $reason,
                'label'      => self::widget_label( $widget ),
                'group'      => $group,
            ),
            $extra
        );
    }

    private static function collect( $el, $path, $group, &$fields, &$skipped ) {
        $type   = isset( $el->elType ) ? (string) $el->elType : '';
        $widget = isset( $el->widgetType ) ? (string) $el->widgetType : '';
        $id     = isset( $el->id ) ? (string) $el->id : '';
        if ( 'widget' !== $type ) {
            if ( ! in_array( $type, array( 'container', 'section', 'column' ), true ) ) {
                self::skip( $skipped, $group, $id, $type, 0 === strpos( $type, 'e-' ) ? 'atomic_element' : 'unsupported_element' );
            }
            return;
        }
        if ( 'global' === $widget || isset( $el->templateID ) ) {
            self::skip( $skipped, $group, $id, $widget, 'global_widget' );
            return;
        }
        if ( 0 === strpos( $widget, 'e-' ) ) {
            self::skip( $skipped, $group, $id, $widget, 'atomic_element' );
            return;
        }
        if ( in_array( $widget, self::CODE_WIDGETS, true ) ) {
            self::skip( $skipped, $group, $id, $widget, 'custom_code' );
            return;
        }
        if ( ! isset( self::REGISTRY[ $widget ] ) ) {
            self::skip( $skipped, $group, $id, $widget, 'unsupported_widget' );
            return;
        }
        $settings = ( isset( $el->settings ) && is_object( $el->settings ) ) ? $el->settings : null;
        if ( ! $settings ) {
            return; // "settings": [] means every setting is at its default: there is no stored text.
        }
        $dynamic = ( isset( $settings->__dynamic__ ) && is_object( $settings->__dynamic__ ) ) ? $settings->__dynamic__ : null;
        $base    = array_merge( $path, array( 'settings' ) );

        foreach ( self::REGISTRY[ $widget ] as $spec ) {
            $key   = $spec[0];
            $rule  = $spec[1];
            $label = $spec[2];
            $sub   = isset( $spec[3] ) ? $spec[3] : null;
            if ( $dynamic && isset( $dynamic->$key ) ) {
                self::skip( $skipped, $group, $id, $widget, 'dynamic_tag', array( 'setting' => $key, 'field_id' => "$id:$key" ) );
                continue;
            }
            if ( ! property_exists( $settings, $key ) ) {
                continue;
            }
            $val = $settings->$key;

            if ( 'alt' === $rule ) {
                if ( ! is_object( $val ) || empty( $val->url ) ) {
                    continue;
                }
                if ( ! empty( $val->id ) ) {
                    // Elementor prints the media library's alt text for library images, so editing it
                    // here would change every use of the image across the site.
                    self::skip( $skipped, $group, $id, $widget, 'alt_from_attachment', array( 'setting' => $key ) );
                    continue;
                }
                $stored   = ( isset( $val->alt ) && is_string( $val->alt ) ) ? $val->alt : '';
                $fields[] = self::field( "$id:$key:alt", $widget, 'plain', $label, $stored, array_merge( $base, array( $key, 'alt' ) ), $group );
                continue;
            }

            if ( null !== $sub ) {
                if ( ! is_array( $val ) ) {
                    continue;
                }
                foreach ( $val as $n => $item ) {
                    if ( ! is_object( $item ) || ! isset( $item->$sub ) || ! is_string( $item->$sub ) ) {
                        continue;
                    }
                    $item_key = ( isset( $item->_id ) && is_string( $item->_id ) && '' !== $item->_id ) ? $item->_id : '#' . $n;
                    $g = isset( self::ITEM_WIDGETS[ $widget ] ) ? self::item_group( $el, $n ) : $group;
                    if ( isset( $item->__dynamic__ ) && is_object( $item->__dynamic__ ) && isset( $item->__dynamic__->$sub ) ) {
                        self::skip( $skipped, $g, $id, $widget, 'dynamic_tag', array( 'setting' => "$key.$n.$sub", 'field_id' => "$id:$key:$item_key:$sub" ) );
                        continue;
                    }
                    $fields[] = self::field( "$id:$key:$item_key:$sub", $widget, self::kind( $rule, $item->$sub ), $label . ' ' . ( $n + 1 ), $item->$sub, array_merge( $base, array( $key, $n, $sub ) ), $g );
                }
                continue;
            }

            if ( ! is_string( $val ) ) {
                continue;
            }
            if ( 'heading' === $widget ) {
                $label .= ' (' . ( ( isset( $settings->header_size ) && is_string( $settings->header_size ) ) ? $settings->header_size : 'h2' ) . ')';
            }
            $fields[] = self::field( "$id:$key", $widget, self::kind( $rule, $val ), $label, $val, array_merge( $base, array( $key ) ), $group );
        }
    }

    private static function field( $id, $widget, $kind, $label, $stored, $ref, $group ) {
        $f = array(
            'id'     => $id,
            'widget' => $widget,
            'kind'   => $kind,
            'label'  => $label,
            'value'  => 'rich' === $kind ? $stored : self::to_text( $stored ),
            'group'  => $group,
            'ref'    => $ref,
            'stored' => $stored,
        );
        if ( 'rich' === $kind ) {
            $lock = self::lock_reason( $stored );
            if ( $lock ) {
                $f['locked'] = $lock;
            }
        }
        return $f;
    }

    /** 'auto' settings are plain text unless the stored value already carries markup. */
    private static function kind( $rule, $value ) {
        if ( 'rich' === $rule ) {
            return 'rich';
        }
        return preg_match( '/<[a-zA-Z\/!]/', (string) $value ) ? 'rich' : 'plain';
    }

    /** Rich values that a small text editor cannot represent are shown read-only. */
    private static function lock_reason( $html ) {
        if ( preg_match( '/<!--\s*\/?wp:/', $html ) ) {
            return 'block_markup';
        }
        if ( preg_match( '/<(script|style|iframe|form|object|embed)\b/i', $html ) ) {
            return 'embedded_code';
        }
        if ( function_exists( 'get_shortcode_regex' ) && preg_match( '/' . get_shortcode_regex() . '/', $html ) ) {
            return 'shortcode';
        }
        return '';
    }

    // ------------------------------------------------------------------ values

    /** A stored plain value is HTML text: decode it for display. */
    public static function to_text( $stored ) {
        return html_entity_decode( (string) $stored, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
    }

    /**
     * Storage form of typed plain text, the exact inverse of to_text(). Elementor prints these
     * settings as HTML, so "<" and ">" are always escaped; "&" is escaped only where it would start
     * a character reference (for PHP or for a browser), so "Tom & Jerry" stays readable in
     * Elementor's own panel.
     */
    public static function plain_to_storage( $text ) {
        $text = preg_replace( '/&(?=[A-Za-z][A-Za-z0-9]*;|#[0-9]|#[xX][0-9A-Fa-f]|(?:' . self::LEGACY_REFS . '))/', '&amp;', (string) $text );
        return str_replace( array( '<', '>' ), array( '&lt;', '&gt;' ), $text );
    }

    /**
     * Rich values: users with unfiltered_html keep what they wrote, as with Elementor's own save;
     * everyone else gets wp_kses_post, which is what Elementor's save applies to them.
     */
    private static function rich_to_storage( $html ) {
        return current_user_can( 'unfiltered_html' ) ? $html : wp_kses_post( $html );
    }

    private static function &node( &$tree, $ref ) {
        $node = &$tree;
        foreach ( $ref as $k ) {
            if ( is_object( $node ) ) {
                $node = &$node->$k;
            } else {
                $node = &$node[ $k ];
            }
        }
        return $node;
    }

    private static function set_ref( &$tree, $ref, $value ) {
        $node = &self::node( $tree, $ref );
        $node = $value;
    }

    private static function encode_like( $tree, $precision ) {
        $prev = ini_get( 'serialize_precision' );
        if ( null !== $precision ) {
            ini_set( 'serialize_precision', (string) $precision ); // phpcs:ignore WordPress.PHP.IniSet.Risky, Squiz.PHP.DiscouragedFunctions.Discouraged -- restored right below.
        }
        $json = wp_json_encode( $tree );
        ini_set( 'serialize_precision', $prev ); // phpcs:ignore WordPress.PHP.IniSet.Risky, Squiz.PHP.DiscouragedFunctions.Discouraged -- restores the previous value.
        return $json;
    }

    /**
     * Float spelling that reproduces the stored bytes: data saved under serialize_precision=17
     * stores 12.800000000000001 where the PHP 7.1+ default writes 12.8.
     */
    private static function detect_precision( $tree, $raw ) {
        foreach ( array( null, 17 ) as $p ) {
            if ( self::encode_like( $tree, $p ) === $raw ) {
                return $p;
            }
        }
        return null;
    }

    /**
     * Validates $changes against the tree and applies them in memory.
     *
     * @return array|WP_Error [ tree, changed field ids ]
     */
    private static function apply_changes( $tree, $changes ) {
        if ( ! is_array( $changes ) ) {
            return new WP_Error( 'elementor_bad_field', 'Changes must be an object of field ids and text.', array( 'status' => 400 ) );
        }
        list( $fields ) = self::index( $tree );
        $total          = 0;
        $changed        = array();
        foreach ( $changes as $id => $value ) {
            $id    = (string) $id;
            $field = self::field_by_id( $fields, $id );
            if ( ! $field ) {
                return new WP_Error( 'elementor_bad_field', "Field $id cannot be edited here.", array( 'status' => 400, 'field' => $id ) );
            }
            if ( ! empty( $field['locked'] ) ) {
                return new WP_Error( 'elementor_locked_field', "Field $id is read-only ({$field['locked']}).", array( 'status' => 400, 'field' => $id, 'reason' => $field['locked'] ) );
            }
            if ( ! is_string( $value ) ) {
                return new WP_Error( 'elementor_bad_field', "Field $id needs text.", array( 'status' => 400, 'field' => $id ) );
            }
            $total += strlen( $value );
            if ( $total > self::MAX_VALUES ) {
                return new WP_Error( 'editor_too_large', 'The content is too large to save.', array( 'status' => 413 ) );
            }
            // Compare as the client sees the value, so resubmitting an unchanged field never
            // rewrites how it is stored.
            if ( 'rich' === $field['kind'] ) {
                if ( $value === $field['stored'] ) {
                    continue;
                }
                $stored = self::rich_to_storage( $value );
            } else {
                if ( self::to_text( $field['stored'] ) === $value ) {
                    continue;
                }
                $stored = self::plain_to_storage( $value );
            }
            if ( $stored === $field['stored'] ) {
                continue;
            }
            self::set_ref( $tree, $field['ref'], $stored );
            $changed[] = $id;
        }
        return array( $tree, $changed );
    }

    // ------------------------------------------------------------------ write

    /**
     * PUT /editor/elementor/{id}: write changed text, and optionally title/status, to the page.
     *
     * @param WP_Post $post   Post being edited (already checked by the editor API).
     * @param array   $params version, changes, title?, status?, date_gmt?
     * @return array|WP_Error
     */
    public static function save( $post, $params ) {
        $off = self::switched_off();
        if ( $off ) {
            return $off;
        }
        if ( ! self::is_elementor_post( $post->ID ) ) {
            return new WP_Error( 'elementor_not_builder', 'This page is not built with Elementor.', array( 'status' => 400 ) );
        }
        if ( ! self::is_active() ) {
            // Checked before anything else: never write Elementor data without Elementor.
            return self::blocker_error( $post );
        }
        $perm = self::can_edit( $post );
        if ( is_wp_error( $perm ) ) {
            return $perm;
        }
        $blocker = self::blocker_error( $post );
        if ( $blocker ) {
            return $blocker;
        }
        $version = isset( $params['version'] ) ? (string) $params['version'] : '';
        if ( '' === $version ) {
            return new WP_Error( 'elementor_bad_field', 'The page version is missing.', array( 'status' => 400 ) );
        }
        $post_data = self::post_changes( $post, $params );
        if ( is_wp_error( $post_data ) ) {
            return $post_data;
        }
        $changes = isset( $params['changes'] ) ? $params['changes'] : array();

        $lock = self::acquire( $post->ID );
        if ( false === $lock ) {
            return new WP_Error( 'editor_conflict', 'Another save of this page is in progress. Try again.', array( 'status' => 409 ) );
        }
        try {
            return self::save_locked( $post, $version, $changes, $post_data );
        } finally {
            self::release( $lock );
        }
    }

    private static function save_locked( $post, $version, $changes, $post_data ) {
        global $wpdb;
        $row = self::read_row( $post->ID );
        if ( is_wp_error( $row ) ) {
            return $row;
        }
        list( $meta_id, $raw ) = $row;
        if ( ! hash_equals( md5( $raw ), $version ) ) {
            return self::conflict( md5( $raw ) );
        }
        $tree = self::decode( $raw );
        if ( is_wp_error( $tree ) ) {
            return $tree;
        }
        // Before apply_changes(): it edits the decoded objects in place.
        $precision = self::detect_precision( $tree, $raw );
        $applied   = self::apply_changes( $tree, $changes );
        if ( is_wp_error( $applied ) ) {
            return $applied;
        }
        list( $new_tree, $changed ) = $applied;

        if ( ! $changed && ! $post_data ) {
            return array( 'version' => md5( $raw ), 'changed' => 0, 'fields' => array() );
        }

        $json = $raw;
        if ( $changed ) {
            $json = self::encode_like( $new_tree, $precision );
            if ( ! is_string( $json ) || '' === $json ) {
                return new WP_Error( 'elementor_save_failed', 'The page could not be encoded.', array( 'status' => 500 ) );
            }
            // Compare-and-swap: the row is replaced only if it still holds the bytes the version was
            // computed from. Elementor's own saves do not take our lock, so this is the real guard.
            // Writing the row directly also keeps Elementor's REST sanitizer (which re-runs kses over
            // the whole tree and turns {} into []) out of the way without touching its filters.
            // Matched by hash, not by resending the old bytes, so the query stays about one page in
            // size and a large page does not run into max_allowed_packet.
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- compare-and-swap; caches are cleared below.
            $done = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->postmeta} SET meta_value = %s WHERE meta_id = %d AND MD5(meta_value) = %s", $json, $meta_id, md5( $raw ) ) );
            wp_cache_delete( $post->ID, 'post_meta' );
            if ( false === $done ) {
                // A failed statement wrote nothing; reporting it as a conflict would loop forever.
                return new WP_Error( 'elementor_save_failed', 'The page could not be saved. Nothing was changed.', array( 'status' => 500 ) );
            }
            if ( 1 !== $done ) {
                $now = self::read_row( $post->ID );
                return self::conflict( is_wp_error( $now ) ? null : md5( $now[1] ) );
            }
            // A direct UPDATE of ASCII-only JSON cannot be altered on the way in, so different bytes
            // here mean another writer (e.g. an Elementor publish) saved right after us. Their save
            // stays; putting our old bytes back would erase it.
            $check = self::read_meta_id( $meta_id );
            if ( $check !== $json ) {
                return self::conflict( null === $check ? null : md5( $check ) );
            }
            // One level of undo, written only by the save that won the swap.
            update_metadata( 'post', $post->ID, self::META_PREV, wp_slash( $raw ) );
            do_action( 'updated_post_meta', $meta_id, $post->ID, self::META_DATA, $json ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- a WordPress core hook, called on purpose.
            self::invalidate( $post->ID );
        }

        $result  = self::touch_post( $post->ID, $post_data, (bool) $changed );
        $warning = null;
        if ( is_wp_error( $result ) ) {
            if ( ! $changed ) {
                return $result;
            }
            // The texts are already stored: report the save with its new version so the client
            // does not retry from the old one; only the title/status/revision part is missing.
            $warning = 'post_update_failed';
        }
        $fresh = get_post( $post->ID );
        $out   = array(
            'version'      => md5( $json ),
            'changed'      => count( $changed ),
            'fields'       => $changed,
            'title'        => $fresh->post_title,
            'status'       => $fresh->post_status,
            'date_gmt'     => $fresh->post_date_gmt,
            'modified_gmt' => $fresh->post_modified_gmt,
            'link'         => get_permalink( $fresh ),
        );
        if ( $warning ) {
            $out['warning'] = $warning;
        }
        return $out;
    }

    private static function conflict( $current ) {
        return new WP_Error( 'editor_conflict', 'This page was changed somewhere else since you opened it.', array( 'status' => 409, 'current_version' => $current ) );
    }

    private static function read_meta_id( $meta_id ) {
        global $wpdb;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- verifies the stored bytes, so it must not come from a cache.
        $v = $wpdb->get_var( $wpdb->prepare( "SELECT meta_value FROM {$wpdb->postmeta} WHERE meta_id = %d", $meta_id ) );
        return is_string( $v ) ? $v : null;
    }

    /** MySQL named lock per page. Null when the database has no named locks (then the swap alone guards). */
    private static function acquire( $post_id ) {
        global $wpdb;
        $name = 'copyroom_el_' . substr( md5( $wpdb->postmeta ), 0, 8 ) . '_' . (int) $post_id;
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- named lock, not data.
        $got = $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, %d)', $name, self::LOCK_WAIT ) );
        if ( null === $got ) {
            return null;
        }
        if ( '1' === (string) $got ) {
            return $name;
        }
        // SQLite (WordPress Playground, the SQLite Database Integration plugin) has no named locks and answers GET_LOCK with some other
        // value (for example '1=1'). Only an explicit '0' means busy there; anything else means "no locks", and the swap alone guards.
        if ( self::is_sqlite() && '0' !== (string) $got ) {
            return null;
        }
        return false;
    }

    /** True when WordPress runs on the SQLite Database Integration instead of MySQL/MariaDB. */
    private static function is_sqlite() {
        global $wpdb;
        if ( defined( 'DB_ENGINE' ) && 'sqlite' === DB_ENGINE ) {
            return true;
        }
        return defined( 'SQLITE_DB_DROPIN_VERSION' ) || ( class_exists( 'WP_SQLite_DB', false ) && $wpdb instanceof WP_SQLite_DB );
    }

    private static function release( $name ) {
        global $wpdb;
        if ( is_string( $name ) ) {
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- named lock, not data.
            $wpdb->query( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $name ) );
        }
    }

    /**
     * Title and status changes, with the same rules as the block editor's save.
     *
     * @return array|WP_Error wp_update_post() fields (empty when nothing changes)
     */
    private static function post_changes( $post, $params ) {
        $data = array();
        if ( isset( $params['title'] ) && null !== $params['title'] && (string) $params['title'] !== $post->post_title ) {
            $data['post_title'] = (string) $params['title'];
        }
        $status = isset( $params['status'] ) ? $params['status'] : null;
        if ( null === $status ) {
            return $data;
        }
        if ( ! in_array( $status, array( 'draft', 'pending', 'publish' ), true ) ) {
            return new WP_Error( 'editor_bad_status', 'Unknown status.', array( 'status' => 400 ) );
        }
        if ( 'publish' === $status && ! current_user_can( get_post_type_object( $post->post_type )->cap->publish_posts ) ) {
            return new WP_Error( 'editor_cannot_publish', 'This WordPress account can save drafts but cannot publish.', array( 'status' => 403 ) );
        }
        if ( $status !== $post->post_status ) {
            $data['post_status'] = $status;
        }
        return $data;
    }

    /** Elementor's post CSS file and element cache are rebuilt on the next view. */
    private static function invalidate( $post_id ) {
        if ( class_exists( '\Elementor\Core\Files\CSS\Post' ) ) {
            \Elementor\Core\Files\CSS\Post::create( $post_id )->delete();
        }
        delete_post_meta( $post_id, '_elementor_element_cache' );
    }

    /**
     * One wp_update_post() for everything Elementor's own save does to the post itself: the plain
     * text copy of the page in post_content (as DB::save_plain_text builds it), a new modified
     * date, save_post, and a revision that Elementor fills with the page data. Title and status
     * changes ride along in the same update.
     */
    private static function touch_post( $post_id, $post_data, $data_changed ) {
        $data = array_merge( array( 'ID' => $post_id ), $post_data );
        if ( $data_changed ) {
            $plain = self::plain_text( $post_id );
            if ( null !== $plain ) {
                $data['post_content'] = $plain;
            }
        }
        $force = '__return_false';
        if ( $data_changed ) {
            add_filter( 'wp_save_post_revision_check_for_changes', $force );
        }
        $result = wp_update_post( wp_slash( $data ), true );
        remove_filter( 'wp_save_post_revision_check_for_changes', $force );
        clean_post_cache( $post_id );
        if ( is_wp_error( $result ) ) {
            return new WP_Error( 'editor_save_failed', $result->get_error_message(), array( 'status' => 500 ) );
        }
        return true;
    }

    private static function plain_text( $post_id ) {
        if ( ! isset( \Elementor\Plugin::$instance->db ) || ! method_exists( \Elementor\Plugin::$instance->db, 'get_plain_text' ) ) {
            return null;
        }
        $tags = isset( \Elementor\Plugin::$instance->dynamic_tags ) ? \Elementor\Plugin::$instance->dynamic_tags : null;
        $mode = $tags ? $tags->get_parsing_mode() : null;
        if ( $tags ) {
            $tags->set_parsing_mode( 'remove' );
        }
        $text = \Elementor\Plugin::$instance->db->get_plain_text( $post_id );
        if ( $tags ) {
            $tags->set_parsing_mode( $mode );
        }
        return is_string( $text ) ? $text : null;
    }

    // ------------------------------------------------------------------ preview

    /**
     * Page data with unsaved changes applied, for a front-end preview. Same checks and the same
     * storage rules as a save, so the preview shows what a save would keep.
     *
     * @return string|WP_Error JSON
     */
    public static function preview_data( $post, $version, $changes ) {
        $off = self::switched_off();
        if ( $off ) {
            return $off;
        }
        if ( ! self::is_elementor_post( $post->ID ) ) {
            return new WP_Error( 'elementor_not_builder', 'This page is not built with Elementor.', array( 'status' => 400 ) );
        }
        if ( ! self::is_active() ) {
            return self::blocker_error( $post );
        }
        $perm = self::can_edit( $post );
        if ( is_wp_error( $perm ) ) {
            return $perm;
        }
        // Elementor previews the user's own newer autosave instead of the page.
        if ( self::has_autosave( $post ) ) {
            return new WP_Error( 'elementor_autosave', 'This page has unpublished changes in Elementor. Publish or discard them in Elementor first.', array( 'status' => 409 ) );
        }
        $row = self::read_row( $post->ID );
        if ( is_wp_error( $row ) ) {
            return $row;
        }
        if ( ! hash_equals( md5( $row[1] ), (string) $version ) ) {
            return self::conflict( md5( $row[1] ) );
        }
        $tree = self::decode( $row[1] );
        if ( is_wp_error( $tree ) ) {
            return $tree;
        }
        $precision = self::detect_precision( $tree, $row[1] );
        $applied   = self::apply_changes( $tree, null === $changes ? array() : $changes );
        if ( is_wp_error( $applied ) ) {
            return $applied;
        }
        if ( ! $applied[1] ) {
            return $row[1];
        }
        return self::encode_like( $applied[0], $precision );
    }

    /** get_post_metadata: the previewed page's data comes from the preview, never from the database. */
    public function preview_meta( $value, $object_id, $meta_key, $single ) {
        unset( $single );
        if ( self::META_DATA !== $meta_key ) {
            return $value;
        }
        $data = Copyroom_Editor_API::preview_payload();
        if ( ! $data || ! isset( $data['elementor_data'] ) || (int) $object_id !== (int) $data['post_id'] ) {
            return $value;
        }
        return array( $data['elementor_data'] );
    }

    /**
     * Elementor's element cache holds rendered HTML of the saved page: turn it off for the preview
     * request so the unsaved text renders, and so the preview is never written into that cache.
     */
    public function preview_no_element_cache( $value ) {
        $data = Copyroom_Editor_API::preview_payload();
        return ( $data && isset( $data['elementor_data'] ) ) ? 'disable' : $value;
    }
}
