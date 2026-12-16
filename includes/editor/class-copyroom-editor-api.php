<?php
// Copyroom editor server code. Forked on 2026-11-29 from the WP Warden care-plan editor; this repo is now its only home.
/**
 * Content editor API (copyroom/v1/editor/*).
 *
 * The editor runs in the writer's browser inside wp-admin and calls these routes directly. Each
 * request is signed in with the WordPress cookie and the REST nonce, and every action is checked
 * against the signed-in user's own WordPress capabilities: a Contributor can write drafts but not
 * publish, an Author can publish their own posts, and so on.
 *
 * Every route has a permission_callback (permission()) that requires a signed-in user, then
 * Copyroom_Access (who may write in Copyroom), then the user's own capabilities.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Copyroom_Editor_API {

    const NAMESPACE_V1     = 'copyroom/v1';
    const MAX_CONTENT      = 2097152; // 2 MB of post_content.
    const RATE_LIMIT       = 120;     // Writes per user per window.
    const RATE_WINDOW      = 600;
    const PREVIEW_TTL      = 120;     // Seconds a preview link stays valid.
    const PREVIEW_MAX_USES = 4;       // Main-document renders one link allows (iframe, reload, new tab).
    const LIST_STATUSES    = array( 'draft', 'pending', 'future', 'publish', 'private' );
    const MAX_UPLOAD       = 10485760; // 10 MB per image.
    const SIDELOAD_MAX_BYTES = 15728640; // Most that is read from an image address (15 MB); a longer picture is cut off and refused.
    const UPLOAD_MIMES     = array( 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif' );

    public function init() {
        add_action( 'rest_api_init', array( $this, 'register_routes' ) );

        // Front-end preview of an unsaved draft (see preview()).
        add_filter( 'determine_current_user', array( $this, 'preview_user' ), 40 );
        add_action( 'init', array( $this, 'preview_early' ), 1 );
        add_filter( 'the_preview', array( $this, 'preview_post' ), 20 );
        add_filter( 'show_admin_bar', array( $this, 'preview_hide_admin_bar' ), 100 );
        add_action( 'send_headers', array( $this, 'preview_headers' ), 99 );
    }

    // ------------------------------------------------------------------ authentication
    // Copyroom runs inside the site's own admin: the browser is already signed in and every call carries the REST nonce
    // (WordPress itself refuses a missing or stale nonce and then treats the request as logged out). Access is decided by
    // Copyroom_Access (who may write in Copyroom) and then by the user's own capabilities.

    /** True when the dispatched route object belongs to the editor namespace. */
    private static function is_editor_route( $route ) {
        return 0 === strpos( (string) $route, '/' . self::NAMESPACE_V1 . '/editor/' );
    }

    /** permission_callback for every editor route. */
    public function permission( $request ) {
        unset( $request );
        if ( ! is_user_logged_in() ) {
            return new WP_Error( 'editor_bad_session', 'Sign in to WordPress to use Copyroom.', array( 'status' => 401 ) );
        }
        if ( ! Copyroom_Access::may_write( get_current_user_id() ) ) {
            return new WP_Error( 'editor_forbidden', 'Copyroom is not switched on for this WordPress account.', array( 'status' => 403 ) );
        }
        if ( ! current_user_can( 'edit_posts' ) ) {
            return new WP_Error( 'editor_forbidden', 'This WordPress account cannot write posts.', array( 'status' => 403 ) );
        }
        // An extra sign-in check another plugin may add for Copyroom only (WordPress's own sign-in rules are never touched).
        if ( ! apply_filters( 'copyroom_session_ok', true, get_current_user_id() ) ) {
            return new WP_Error( 'copyroom_session_check', 'Confirm your sign-in for Copyroom first.', array( 'status' => 403 ) );
        }
        return true;
    }

    private static function rate_limited() {
        $key   = 'copyroom_rl_' . get_current_user_id();
        $count = (int) get_transient( $key );
        if ( $count >= self::RATE_LIMIT ) {
            return true;
        }
        set_transient( $key, $count + 1, self::RATE_WINDOW );
        return false;
    }

    // ------------------------------------------------------------------ routes

    public function register_routes() {
        $perm = array( $this, 'permission' );
        $base = '/editor';
        register_rest_route( self::NAMESPACE_V1, $base . '/me', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'me' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/posts', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'list_posts' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/post', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'create_post' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/post/(?P<id>\d+)', array(
            array(
                'methods'             => 'GET',
                'callback'            => array( $this, 'get_post' ),
                'permission_callback' => $perm,
            ),
            array(
                'methods'             => 'PUT',
                'callback'            => array( $this, 'update_post' ),
                'permission_callback' => $perm,
            ),
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/media', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'upload_media' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/media/sideload', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'sideload_media' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/link-search', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'link_search' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/taxonomies', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'taxonomies' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/preview', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'preview' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/styles', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'styles' ),
            'permission_callback' => $perm,
        ) );
        // Font files for the editor canvas. Requires the same permission as the other editor routes
        // (the font URLs carry the REST nonce for cookie auth); limited to font files inside the
        // theme root or wp-content/fonts.
        register_rest_route( self::NAMESPACE_V1, $base . '/font', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'font' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/validate', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'validate' ),
            'permission_callback' => $perm,
        ) );
        register_rest_route( self::NAMESPACE_V1, $base . '/elementor/(?P<id>\d+)', array(
            array(
                'methods'             => 'GET',
                'callback'            => array( $this, 'get_elementor' ),
                'permission_callback' => $perm,
            ),
            array(
                'methods'             => 'PUT',
                'callback'            => array( $this, 'update_elementor' ),
                'permission_callback' => $perm,
            ),
        ) );
    }

    /** What the current user may do, for the editor UI. */
    public function me() {
        $user = wp_get_current_user();
        $caps = array();
        foreach ( self::post_types() as $type ) {
            $obj = get_post_type_object( $type );
            if ( ! $obj ) {
                continue;
            }
            $caps[ $type ] = array(
                'create'  => current_user_can( $obj->cap->create_posts ),
                'publish' => current_user_can( $obj->cap->publish_posts ),
                'others'  => current_user_can( $obj->cap->edit_others_posts ),
            );
        }
        return rest_ensure_response( array(
            'user'           => array(
                'id'           => (int) $user->ID,
                'display_name' => $user->display_name,
                'roles'        => array_values( $user->roles ),
            ),
            'capabilities'   => $caps,
            'types'          => self::types_for_ui(),
            'upload_files'   => current_user_can( 'upload_files' ),
            'unfiltered_html' => current_user_can( 'unfiltered_html' ),
            'wp_version'     => get_bloginfo( 'version' ),
            'rtl'            => self::user_is_rtl(),
            'plugin_version' => COPYROOM_VERSION,
            'copyroom'       => 1,
            // Integers are feature versions; the filter lets a test simulate an older plugin. The cast
            // keeps an emptied list a JSON object.
            'features'       => (object) apply_filters( 'copyroom_editor_features', self::features() ),
            'site'           => array(
                'name' => get_bloginfo( 'name' ),
                'url'  => home_url( '/' ),
            ),
        ) );
    }

    /**
     * Text direction of the signed-in user's own language. REST requests run in the site language (the editor does not send
     * `_locale=user`), so a plain is_rtl() is false for an Arabic user on an English site, while the admin page itself is already RTL.
     */
    private static function user_is_rtl() {
        if ( ! function_exists( 'switch_to_user_locale' ) ) {
            return is_rtl();
        }
        $switched = switch_to_user_locale( get_current_user_id() );
        $rtl      = is_rtl();
        if ( $switched ) {
            restore_previous_locale();
        }
        return $rtl;
    }

    /** Content types the editor can open: every public type that shows in the admin and supports the editor, plus posts and pages. */
    public static function post_types() {
        $types = array( 'post', 'page' );
        foreach ( get_post_types( array( 'show_ui' => true ), 'objects' ) as $name => $obj ) {
            if ( in_array( $name, array( 'attachment', 'wp_block', 'wp_template', 'wp_template_part', 'wp_navigation', 'wp_global_styles', 'wp_font_family', 'wp_font_face', 'revision', 'nav_menu_item', 'custom_css', 'customize_changeset', 'oembed_cache', 'user_request', 'elementor_library', 'e-floating-buttons' ), true ) ) {
                continue;
            }
            if ( post_type_supports( $name, 'editor' ) && ! in_array( $name, $types, true ) ) {
                $types[] = $name;
            }
        }
        $allowed = Copyroom_Settings::allowed_types();
        if ( $allowed ) {
            $types = array_values( array_intersect( $types, array_merge( array( 'post', 'page' ), $allowed ) ) );
        }
        return (array) apply_filters( 'copyroom_post_types', $types );
    }

    /** The type list the editor shows as tabs: name, plural and singular label. */
    private static function types_for_ui() {
        $out = array();
        foreach ( self::post_types() as $name ) {
            $obj = get_post_type_object( $name );
            if ( $obj ) {
                $out[] = array( 'name' => $name, 'label' => $obj->labels->name, 'singular' => $obj->labels->singular_name );
            }
        }
        return $out;
    }

    private static function features() {
        return Copyroom_Features::all();
    }

    public function list_posts( $request ) {
        $type = $request->get_param( 'type' );
        $type = in_array( $type, self::post_types(), true ) ? $type : 'post';
        $obj      = get_post_type_object( $type );
        $per_page = (int) $request->get_param( 'per_page' );
        $per_page = $per_page > 0 ? min( 50, $per_page ) : 20;
        $args     = array(
            'post_type'      => $type,
            'post_status'    => self::LIST_STATUSES,
            'posts_per_page' => $per_page,
            'paged'          => max( 1, (int) $request->get_param( 'page' ) ),
            'orderby'        => 'modified',
            'order'          => 'DESC',
            'no_found_rows'  => false,
        );
        if ( ! current_user_can( $obj->cap->edit_others_posts ) ) {
            $args['author'] = get_current_user_id();
        }
        $search = (string) $request->get_param( 'search' );
        if ( '' !== $search ) {
            $args['s'] = substr( $search, 0, 100 );
        }
        $q   = new WP_Query( $args );
        $out = array();
        foreach ( $q->posts as $p ) {
            if ( ! current_user_can( 'edit_post', $p->ID ) ) {
                continue;
            }
            $out[] = array(
                'id'           => (int) $p->ID,
                'type'         => $p->post_type,
                'title'        => $p->post_title,
                'status'       => $p->post_status,
                'modified_gmt' => $p->post_modified_gmt,
                'date_gmt'     => $p->post_date_gmt,
                'author'       => get_the_author_meta( 'display_name', $p->post_author ),
                'link'         => get_permalink( $p ),
                'builder'      => self::builder_of( $p ),
                'elementor_text' => Copyroom_Elementor_Text::can_open( $p ),
            );
        }
        return rest_ensure_response( array(
            'posts' => $out,
            'total' => (int) $q->found_posts,
            'pages' => (int) $q->max_num_pages,
        ) );
    }

    /** 'elementor', 'divi' or null: pages built with a page builder are not edited as blocks. */
    private static function builder_of( $post ) {
        if ( 'builder' === get_post_meta( $post->ID, '_elementor_edit_mode', true ) ) {
            return 'elementor';
        }
        if ( 'on' === get_post_meta( $post->ID, '_et_pb_use_builder', true ) ) {
            return 'divi';
        }
        return null;
    }

    private static function post_payload( $p ) {
        $thumb = (int) get_post_thumbnail_id( $p->ID );
        return array(
            'id'             => (int) $p->ID,
            'type'           => $p->post_type,
            'title'          => $p->post_title,
            'content'        => $p->post_content,
            'excerpt'        => $p->post_excerpt,
            'slug'           => $p->post_name,
            'status'         => $p->post_status,
            'date_gmt'       => $p->post_date_gmt,
            'modified_gmt'   => $p->post_modified_gmt,
            'version'        => self::version_of( $p ),
            'parent'         => (int) $p->post_parent,
            'categories'     => 'post' === $p->post_type ? wp_get_post_categories( $p->ID ) : array(),
            'tags'           => 'post' === $p->post_type ? wp_get_post_tags( $p->ID, array( 'fields' => 'names' ) ) : array(),
            'featured_media' => $thumb ? array( 'id' => $thumb, 'url' => wp_get_attachment_image_url( $thumb, 'medium' ) ) : null,
            'link'           => get_permalink( $p ),
            'preview_link'   => get_preview_post_link( $p ),
            'has_blocks'     => has_blocks( $p->post_content ),
            'builder'        => self::builder_of( $p ),
            'elementor_text' => Copyroom_Elementor_Text::can_open( $p ),
            'can_publish'    => current_user_can( get_post_type_object( $p->post_type )->cap->publish_posts ),
            'template'       => 'page' === $p->post_type ? (string) get_page_template_slug( $p ) : '',
        );
    }

    /** Fingerprint of everything a save can overwrite. */
    private static function version_of( $p ) {
        return md5( implode( "\0", array( $p->post_modified_gmt, $p->post_title, $p->post_content, $p->post_excerpt, $p->post_status, $p->post_name, $p->post_date_gmt ) ) );
    }

    private static function editable_post( $id ) {
        $p = get_post( (int) $id );
        if ( ! $p || ! in_array( $p->post_type, self::post_types(), true ) || 'trash' === $p->post_status ) {
            return new WP_Error( 'editor_not_found', 'Post not found.', array( 'status' => 404 ) );
        }
        if ( ! current_user_can( 'edit_post', $p->ID ) ) {
            return new WP_Error( 'editor_forbidden', 'This WordPress account cannot edit this post.', array( 'status' => 403 ) );
        }
        return $p;
    }

    public function get_post( $request ) {
        $p = self::editable_post( $request['id'] );
        if ( is_wp_error( $p ) ) {
            return $p;
        }
        return rest_ensure_response( self::post_payload( $p ) );
    }

    public function create_post( $request ) {
        if ( self::rate_limited() ) {
            return new WP_Error( 'editor_rate_limited', 'Too many saves in a short time. Wait a few minutes and try again.', array( 'status' => 429 ) );
        }
        $type = $request->get_param( 'type' );
        $type = in_array( $type, self::post_types(), true ) ? $type : 'post';
        if ( ! current_user_can( get_post_type_object( $type )->cap->create_posts ) ) {
            return new WP_Error( 'editor_forbidden', 'This WordPress account cannot create this kind of content.', array( 'status' => 403 ) );
        }
        $content = (string) $request->get_param( 'content' );
        if ( strlen( $content ) > self::MAX_CONTENT ) {
            return new WP_Error( 'editor_too_large', 'The content is too large to save.', array( 'status' => 413 ) );
        }
        $id = wp_insert_post( wp_slash( array(
            'post_type'    => $type,
            'post_status'  => 'draft',
            'post_title'   => (string) $request->get_param( 'title' ),
            'post_content' => $content,
            'post_author'  => get_current_user_id(),
        ) ), true );
        if ( is_wp_error( $id ) ) {
            return new WP_Error( 'editor_save_failed', $id->get_error_message(), array( 'status' => 500 ) );
        }
        return new WP_REST_Response( self::post_payload( get_post( $id ) ), 201 );
    }

    public function update_post( $request ) {
        if ( self::rate_limited() ) {
            return new WP_Error( 'editor_rate_limited', 'Too many saves in a short time. Wait a few minutes and try again.', array( 'status' => 429 ) );
        }
        $p = self::editable_post( $request['id'] );
        if ( is_wp_error( $p ) ) {
            return $p;
        }
        // Someone else (or another tab) saved since this copy was loaded: refuse instead of overwriting.
        // `expected_version` also catches a change made within the same second (modified_gmt has
        // one-second resolution); `expected_modified_gmt` alone is still accepted.
        $expected_version = (string) $request->get_param( 'expected_version' );
        $expected         = (string) $request->get_param( 'expected_modified_gmt' );
        $stale            = '' !== $expected_version
            ? ! hash_equals( self::version_of( $p ), $expected_version )
            : ( '' === $expected || $expected !== $p->post_modified_gmt );
        if ( $stale ) {
            return new WP_Error( 'editor_conflict', 'This post was changed somewhere else since you opened it.', array( 'status' => 409, 'modified_gmt' => $p->post_modified_gmt, 'version' => self::version_of( $p ) ) );
        }
        if ( self::builder_of( $p ) ) {
            return new WP_Error( 'editor_builder_page', 'This page is built with a page builder and cannot be saved from this editor.', array( 'status' => 409 ) );
        }
        $type_obj = get_post_type_object( $p->post_type );
        if ( in_array( $p->post_status, array( 'publish', 'future' ), true ) && ! ( $type_obj && current_user_can( $type_obj->cap->publish_posts ) ) ) {
            return new WP_Error( 'editor_cannot_publish', 'This WordPress account can save drafts but cannot publish or update published content.', array( 'status' => 403 ) );
        }

        $data = array( 'ID' => $p->ID );
        foreach ( array( 'title' => 'post_title', 'content' => 'post_content', 'excerpt' => 'post_excerpt', 'slug' => 'post_name' ) as $param => $field ) {
            if ( null !== $request->get_param( $param ) ) {
                $data[ $field ] = (string) $request->get_param( $param );
            }
        }
        if ( isset( $data['post_content'] ) && strlen( $data['post_content'] ) > self::MAX_CONTENT ) {
            return new WP_Error( 'editor_too_large', 'The content is too large to save.', array( 'status' => 413 ) );
        }

        $status = $request->get_param( 'status' );
        if ( null !== $status ) {
            if ( ! in_array( $status, array( 'draft', 'pending', 'publish' ), true ) ) {
                return new WP_Error( 'editor_bad_status', 'Unknown status.', array( 'status' => 400 ) );
            }
            $publishing = 'publish' === $status;
            if ( $publishing && ! current_user_can( get_post_type_object( $p->post_type )->cap->publish_posts ) ) {
                return new WP_Error( 'editor_cannot_publish', 'This WordPress account can save drafts but cannot publish.', array( 'status' => 403 ) );
            }
            $data['post_status'] = $status;
        }

        $template = $request->get_param( 'template' );
        if ( null !== $template && 'page' === $p->post_type ) {
            $template = (string) $template;
            $allowed  = wp_list_pluck( self::page_templates(), 'slug' );
            if ( '' !== $template && ! in_array( $template, $allowed, true ) ) {
                return new WP_Error( 'editor_bad_template', 'That template is not available in this theme.', array( 'status' => 400 ) );
            }
        } else {
            $template = null;
        }

        if ( null !== $request->get_param( 'parent' ) && 'page' === $p->post_type ) {
            $parent = (int) $request->get_param( 'parent' );
            if ( $parent && ( $parent === $p->ID || 'page' !== get_post_type( $parent ) ) ) {
                return new WP_Error( 'editor_bad_parent', 'Pick another page as the parent.', array( 'status' => 400 ) );
            }
            $data['post_parent'] = $parent;
        }

        $terms = self::terms_from_request( $request, $p );
        if ( is_wp_error( $terms ) ) {
            return $terms;
        }

        $featured = $request->get_param( 'featured_media' );
        if ( null !== $featured ) {
            $featured = (int) $featured;
            if ( $featured && ( 'attachment' !== get_post_type( $featured ) || ( ! current_user_can( 'edit_post', $featured ) && ! current_user_can( 'read_post', $featured ) ) ) ) {
                return new WP_Error( 'editor_bad_media', 'That image is not available.', array( 'status' => 400 ) );
            }
        }

        // Snapshot of the published content before it is replaced, in addition to WordPress revisions.
        if ( 'publish' === $p->post_status && isset( $data['post_content'] ) && $data['post_content'] !== $p->post_content ) {
            update_post_meta( $p->ID, '_copyroom_prev_content', wp_slash( $p->post_content ) );
        }

        $result = wp_update_post( wp_slash( $data ), true );
        if ( is_wp_error( $result ) ) {
            return new WP_Error( 'editor_save_failed', $result->get_error_message(), array( 'status' => 500 ) );
        }
        if ( null !== $template ) {
            if ( '' === $template ) {
                delete_post_meta( $p->ID, '_wp_page_template' );
            } else {
                update_post_meta( $p->ID, '_wp_page_template', $template );
            }
        }
        if ( null !== $terms['categories'] ) {
            wp_set_post_categories( $p->ID, $terms['categories'] );
        }
        if ( null !== $terms['tags'] ) {
            wp_set_post_tags( $p->ID, $terms['tags'] );
        }
        if ( null !== $featured ) {
            if ( $featured ) {
                set_post_thumbnail( $p->ID, $featured );
            } else {
                delete_post_thumbnail( $p->ID );
            }
        }
        clean_post_cache( $p->ID );
        do_action( 'copyroom_editor_post_saved', (int) $p->ID );
        return rest_ensure_response( self::post_payload( get_post( $p->ID ) ) );
    }

    // ------------------------------------------------------------------ Elementor text mode

    /** Text fields of an Elementor page (see Copyroom_Elementor_Text). */
    public function get_elementor( $request ) {
        $p = self::editable_post( $request['id'] );
        if ( is_wp_error( $p ) ) {
            return $p;
        }
        return self::elementor_response( Copyroom_Elementor_Text::read( $p ) );
    }

    /** Saves changed text fields (and optionally title/status) of an Elementor page. */
    public function update_elementor( $request ) {
        if ( self::rate_limited() ) {
            return new WP_Error( 'editor_rate_limited', 'Too many saves in a short time. Wait a few minutes and try again.', array( 'status' => 429 ) );
        }
        $p = self::editable_post( $request['id'] );
        if ( is_wp_error( $p ) ) {
            return $p;
        }
        $date   = $request->get_param( 'date_gmt' );
        $result = Copyroom_Elementor_Text::save( $p, array(
            'version'  => $request->get_param( 'version' ),
            'changes'  => $request->get_param( 'changes' ),
            'title'    => $request->get_param( 'title' ),
            'status'   => $request->get_param( 'status' ),
            'date_gmt' => null !== $date ? $date : $request->get_param( 'date' ),
        ) );
        if ( ! is_wp_error( $result ) ) {
            do_action( 'copyroom_editor_post_saved', (int) $p->ID );
        }
        return self::elementor_response( $result );
    }

    /** Errors also carry their details (current_version, field) at the top level for the editor. */
    private static function elementor_response( $result ) {
        if ( ! is_wp_error( $result ) ) {
            return rest_ensure_response( $result );
        }
        $data   = (array) $result->get_error_data();
        $status = isset( $data['status'] ) ? (int) $data['status'] : 500;
        $body   = array_merge( $data, array(
            'code'    => $result->get_error_code(),
            'message' => $result->get_error_message(),
            'data'    => $data,
        ) );
        unset( $body['status'] );
        return new WP_REST_Response( $body, $status );
    }

    /**
     * Categories (existing term ids) and tags (names; new ones need the right to create terms).
     * Returns null for a list the request did not send.
     */
    private static function terms_from_request( $request, $p ) {
        $out = array( 'categories' => null, 'tags' => null );
        if ( 'post' !== $p->post_type ) {
            return $out;
        }
        $cats = $request->get_param( 'categories' );
        if ( is_array( $cats ) ) {
            if ( ! current_user_can( get_taxonomy( 'category' )->cap->assign_terms ) ) {
                return new WP_Error( 'editor_forbidden', 'This WordPress account cannot set categories.', array( 'status' => 403 ) );
            }
            $ids = array();
            foreach ( array_slice( $cats, 0, 50 ) as $id ) {
                $term = get_term( (int) $id, 'category' );
                if ( $term && ! is_wp_error( $term ) ) {
                    $ids[] = (int) $term->term_id;
                }
            }
            $out['categories'] = $ids;
        }
        $tags = $request->get_param( 'tags' );
        if ( is_array( $tags ) ) {
            if ( ! current_user_can( get_taxonomy( 'post_tag' )->cap->assign_terms ) ) {
                return new WP_Error( 'editor_forbidden', 'This WordPress account cannot set tags.', array( 'status' => 403 ) );
            }
            $names = array();
            foreach ( array_slice( $tags, 0, 50 ) as $name ) {
                $name = trim( sanitize_text_field( (string) $name ) );
                if ( '' === $name || strlen( $name ) > 100 ) {
                    continue;
                }
                if ( ! term_exists( $name, 'post_tag' ) && ! current_user_can( get_taxonomy( 'post_tag' )->cap->edit_terms ) ) {
                    continue; // Cannot create new tags: keep only existing ones.
                }
                $names[] = $name;
            }
            $out['tags'] = $names;
        }
        return $out;
    }

    /** Categories (all) and tags (search or most used) for the post settings panel. */
    public function taxonomies( $request ) {
        $cats = get_terms( array( 'taxonomy' => 'category', 'hide_empty' => false, 'number' => 300 ) );
        $search = substr( (string) $request->get_param( 'tag_search' ), 0, 100 );
        $tags = get_terms( array(
            'taxonomy'   => 'post_tag',
            'hide_empty' => false,
            'number'     => 20,
            'orderby'    => '' === $search ? 'count' : 'name',
            'order'      => '' === $search ? 'DESC' : 'ASC',
            'search'     => $search,
        ) );
        $raw_pages = get_pages( array( 'post_status' => 'publish,draft,private', 'number' => 300, 'sort_column' => 'menu_order,post_title' ) );
        $pages     = array();
        foreach ( $raw_pages ? $raw_pages : array() as $pg ) {
            if ( 'publish' === $pg->post_status || current_user_can( 'read_post', $pg->ID ) || current_user_can( 'edit_post', $pg->ID ) ) {
                $pages[] = array( 'id' => (int) $pg->ID, 'title' => $pg->post_title, 'parent' => (int) $pg->post_parent );
            }
        }
        return rest_ensure_response( array(
            'categories' => is_wp_error( $cats ) ? array() : array_map( function ( $t ) {
                return array( 'id' => (int) $t->term_id, 'name' => $t->name, 'parent' => (int) $t->parent );
            }, $cats ),
            'tags'       => is_wp_error( $tags ) ? array() : array_map( function ( $t ) {
                return $t->name;
            }, $tags ),
            'pages'      => $pages,
            'can_create_tags' => current_user_can( get_taxonomy( 'post_tag' )->cap->edit_terms ),
            'templates'       => self::page_templates(),
            'default_category' => (int) get_option( 'default_category', 1 ),
        ) );
    }

    // ------------------------------------------------------------------ preview

    /**
     * Prepares a preview of the editor's current (possibly unsaved) content on the site's real
     * front end. The content is kept in a short-lived transient (never written to the post) and
     * the returned link carries a random token that only works for this one post and only for
     * the next ten minutes: the front-end request then runs as the editing user so WordPress
     * shows its normal draft preview, with this content swapped in.
     */
    public function preview( $request ) {
        if ( self::rate_limited() ) {
            return new WP_Error( 'editor_rate_limited', 'Too many saves in a short time. Wait a few minutes and try again.', array( 'status' => 429 ) );
        }
        $elementor = $request->get_param( 'elementor' );
        if ( is_array( $elementor ) ) {
            return $this->preview_elementor( $request, $elementor );
        }
        $p = self::editable_post( $request->get_param( 'post_id' ) );
        if ( is_wp_error( $p ) ) {
            return $p;
        }
        $content = (string) $request->get_param( 'content' );
        if ( strlen( $content ) > self::MAX_CONTENT ) {
            return new WP_Error( 'editor_too_large', 'The content is too large to save.', array( 'status' => 413 ) );
        }
        $title   = (string) $request->get_param( 'title' );
        $excerpt = (string) $request->get_param( 'excerpt' );
        // Show what a save would keep: same filtering as WordPress applies to this user.
        if ( ! current_user_can( 'unfiltered_html' ) ) {
            $content = wp_kses_post( $content );
            $excerpt = wp_kses_post( $excerpt );
            $title   = wp_kses_post( $title );
        }
        return rest_ensure_response( self::preview_link( $p, array(
            'post_id' => (int) $p->ID,
            'user_id' => get_current_user_id(),
            'title'   => $title,
            'content' => $content,
            'excerpt' => $excerpt,
        ) ) );
    }

    /**
     * Preview of an Elementor page with unsaved text: the changed page data is kept in the
     * preview transient and swapped in for that one front-end request.
     */
    private function preview_elementor( $request, $elementor ) {
        $p = self::editable_post( isset( $elementor['post_id'] ) ? $elementor['post_id'] : 0 );
        if ( is_wp_error( $p ) ) {
            return $p;
        }
        $json = Copyroom_Elementor_Text::preview_data( $p, isset( $elementor['version'] ) ? (string) $elementor['version'] : '', isset( $elementor['changes'] ) ? $elementor['changes'] : array() );
        if ( is_wp_error( $json ) ) {
            return self::elementor_response( $json );
        }
        $title = (string) $request->get_param( 'title' );
        if ( ! current_user_can( 'unfiltered_html' ) ) {
            $title = wp_kses_post( $title );
        }
        return rest_ensure_response( self::preview_link( $p, array(
            'post_id'        => (int) $p->ID,
            'user_id'        => get_current_user_id(),
            'title'          => $title,
            'elementor_data' => $json,
        ) ) );
    }

    private static function preview_link( $p, $payload ) {
        $token = bin2hex( random_bytes( 16 ) );
        $payload['exp']  = time() + self::PREVIEW_TTL;
        $payload['uses'] = 0;
        $payload['ua']   = '';
        set_transient( 'copyroom_prev_' . $token, $payload, self::PREVIEW_TTL );
        $args = ( 'page' === $p->post_type ? array( 'page_id' => $p->ID ) : array( 'p' => $p->ID ) );
        $args['preview']       = 'true';
        // WordPress itself only previews a published post when it receives its own preview nonce.
        $args['preview_id']    = $p->ID;
        $args['preview_nonce'] = wp_create_nonce( 'post_preview_' . $p->ID );
        $args['copyroom_preview']   = $token;
        return array(
            'url'        => add_query_arg( $args, home_url( '/' ) ),
            'expires_in' => self::PREVIEW_TTL,
        );
    }

    /** Why this request's preview link was refused: 'expired' (unknown, old or used up), 'wrong_post', or '' (none). */
    private static $preview_refusal = '';

    /**
     * The token and post id of a front-end preview attempt (a plain GET/HEAD page view carrying a
     * well-formed copyroom_preview token), or null. Never on wp-admin, wp-login, xmlrpc, REST or admin-ajax.
     */
    private static function preview_attempt() {
        if ( empty( $_GET['copyroom_preview'] ) || self::is_rest_request() || ( defined( 'DOING_AJAX' ) && DOING_AJAX ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- authenticated by the random token below, not a form.
            return null;
        }
        $method = isset( $_SERVER['REQUEST_METHOD'] ) ? strtoupper( sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) ) : 'GET';
        if ( 'GET' !== $method && 'HEAD' !== $method ) {
            return null;
        }
        $script = isset( $_SERVER['SCRIPT_NAME'] ) ? basename( sanitize_text_field( wp_unslash( $_SERVER['SCRIPT_NAME'] ) ) ) : '';
        if ( 'index.php' !== $script ) {
            return null;
        }
        $token = is_string( $_GET['copyroom_preview'] ) ? sanitize_text_field( wp_unslash( $_GET['copyroom_preview'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- authenticated by the random token below, not a form.
        if ( ! preg_match( '/^[a-f0-9]{32}$/', $token ) ) {
            return null;
        }
        $pid = isset( $_GET['p'] ) ? (int) $_GET['p'] : ( isset( $_GET['page_id'] ) ? (int) $_GET['page_id'] : 0 ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- authenticated by the random token below, not a form.
        return array( 'token' => $token, 'post_id' => $pid );
    }

    /**
     * True when this request is a REST API call. REST_REQUEST is only defined after WordPress has resolved the user, which is
     * too late for the preview sign-in below, so the address itself is read as well: a rest_route query variable, or a path that
     * contains the REST prefix (wp-json).
     *
     * @param array|null $server Request values; defaults to $_SERVER (a parameter so it can be tested).
     * @param array|null $query  Query variables; defaults to $_GET.
     */
    public static function is_rest_request( $server = null, $query = null ) {
        if ( defined( 'REST_REQUEST' ) && REST_REQUEST ) {
            return true;
        }
        $server = null === $server ? $_SERVER : (array) $server; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- only inspected, never output.
        $query  = null === $query ? $_GET : (array) $query; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only inspected, never output.
        if ( isset( $query['rest_route'] ) ) {
            return true;
        }
        $uri    = isset( $server['REQUEST_URI'] ) ? (string) $server['REQUEST_URI'] : '';
        $path   = '/' . trim( (string) wp_parse_url( $uri, PHP_URL_PATH ), '/' ) . '/';
        $prefix = function_exists( 'rest_get_url_prefix' ) ? rest_get_url_prefix() : 'wp-json';
        return false !== strpos( $path, '/' . trim( (string) $prefix, '/' ) . '/' );
    }

    /** Preview data for this front-end request, or null. Only a plain front-end page view qualifies. */
    public static function preview_payload() {
        static $cache = false;
        if ( false !== $cache ) {
            return $cache;
        }
        $cache = null;
        $try   = self::preview_attempt();
        if ( ! $try ) {
            return $cache;
        }
        $token = $try['token'];
        $data  = get_transient( 'copyroom_prev_' . $token );
        if ( ! is_array( $data ) || empty( $data['post_id'] ) ) {
            self::$preview_refusal = 'expired';
            return $cache;
        }
        if ( $try['post_id'] < 1 || $try['post_id'] !== (int) $data['post_id'] ) {
            self::$preview_refusal = 'wrong_post'; // A token never opens any other post.
            return $cache;
        }
        // The link impersonates the editing user, so it is short-lived, allows a few renders of the
        // page itself (the iframe, a reload, "open in new tab"), and locks to the browser that
        // opened it first. Sub-requests (images, CSS) never carry the token, so they are unaffected.
        $ua   = hash( 'sha256', isset( $_SERVER['HTTP_USER_AGENT'] ) ? (string) wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) : '' ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- hashed, never output.
        $uses = isset( $data['uses'] ) ? (int) $data['uses'] : 0;
        $left = isset( $data['exp'] ) ? (int) $data['exp'] - time() : self::PREVIEW_TTL;
        if ( $uses >= self::PREVIEW_MAX_USES || $left < 1 || ( ! empty( $data['ua'] ) && ! hash_equals( (string) $data['ua'], $ua ) ) ) {
            if ( $uses >= self::PREVIEW_MAX_USES || $left < 1 ) {
                delete_transient( 'copyroom_prev_' . $token );
            }
            self::$preview_refusal = 'expired';
            return $cache;
        }
        $data['ua']   = $ua;
        $data['uses'] = $uses + 1;
        set_transient( 'copyroom_prev_' . $token, $data, $left );
        $cache = $data;
        return $cache;
    }

    /**
     * Runs first on `init`. A valid preview link must not depend on WordPress's own preview nonce:
     * that nonce is bound to the visitor's login session, so it fails for anyone whose browser holds
     * a WordPress login cookie (it was minted without one) and WordPress answers "Sorry, you are not
     * allowed to preview drafts." The token already proves this exact post was approved by the editor
     * session, so the nonce check is skipped for that request only. A refused link gets a short
     * explanation instead of the core message.
     */
    public function preview_early() {
        $data = self::preview_payload();
        if ( $data ) {
            remove_action( 'init', '_show_post_preview' );
            add_filter( 'the_preview', '_set_preview', 10 );
            // Core's canonical redirect also verifies the preview nonce (and drops the preview for a published post).
            remove_action( 'template_redirect', 'redirect_canonical' );
            self::preview_no_cache();
            return;
        }
        if ( '' === self::$preview_refusal ) {
            return;
        }
        $this->preview_refused( self::$preview_refusal );
    }

    /** Page caches and CDNs must never store or serve a preview (or its refusal). */
    private static function preview_no_cache() {
        foreach ( array( 'DONOTCACHEPAGE', 'DONOTCACHEOBJECT', 'DONOTCACHEDB', 'DONOTMINIFY', 'DONOTCDN' ) as $const ) {
            if ( ! defined( $const ) ) {
                define( $const, true ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals -- standard cache-exclusion constants.
            }
        }
        add_filter( 'wp_headers', array( __CLASS__, 'preview_wp_headers' ), 99 );
    }

    public static function preview_wp_headers( $headers ) {
        $headers = is_array( $headers ) ? $headers : array();
        unset( $headers['X-Frame-Options'] );
        $headers['Cache-Control']         = 'no-store, no-cache, must-revalidate, private, max-age=0';
        $headers['Pragma']                = 'no-cache';
        $headers['Expires']               = 'Wed, 11 Jan 1984 05:00:00 GMT';
        $headers['X-LiteSpeed-Cache-Control'] = 'no-cache';
        $headers['X-Accel-Expires']       = '0';
        $headers['Referrer-Policy']       = 'no-referrer';
        $headers['X-Robots-Tag']          = 'noindex, nofollow';
        return $headers;
    }

    /** Short styled page for a link that is expired, used up or for another post. Reveals nothing about posts. */
    private function preview_refused( $why ) {
        // Guessing links is pointless (128-bit tokens), but keep failed attempts bounded anyway.
        $ip   = Copyroom_Access::client_ip();
        $key  = 'copyroom_prev_fail_' . substr( hash( 'sha256', $ip ), 0, 20 );
        $seen = (int) get_transient( $key );
        set_transient( $key, $seen + 1, 600 );
        $code = ( $seen >= 30 ) ? 429 : ( 'wrong_post' === $why ? 403 : 410 );
        if ( 'wrong_post' === $why ) {
            $text = __( 'This preview link does not open this page.', 'copyroom' );
        } else {
            $text = __( 'Preview expired. Go back to the editor and click Refresh to see the latest preview.', 'copyroom' );
        }
        self::preview_no_cache();
        status_header( $code );
        nocache_headers();
        header( 'Content-Type: text/html; charset=utf-8' );
        header( 'Cache-Control: no-store, no-cache, must-revalidate, private, max-age=0' );
        header( 'X-LiteSpeed-Cache-Control: no-cache' );
        header( 'Referrer-Policy: no-referrer' );
        header( 'X-Robots-Tag: noindex, nofollow' );
        header_remove( 'X-Frame-Options' );
        header_remove( 'Set-Cookie' );
        wp_die( esc_html( $text ), esc_html__( 'Preview', 'copyroom' ), array( 'response' => absint( $code ) ) );
        exit;
    }

    public function preview_user( $user_id ) {
        $data = self::preview_payload();
        return $data ? (int) $data['user_id'] : $user_id;
    }

    public function preview_post( $post ) {
        $data = self::preview_payload();
        if ( ! $data || ! is_object( $post ) || (int) $post->ID !== (int) $data['post_id'] ) {
            return $post;
        }
        if ( isset( $data['elementor_data'] ) ) {
            // Elementor renders the page from its data (see Copyroom_Elementor_Text::preview_meta()).
            if ( '' !== $data['title'] ) {
                $post->post_title = $data['title'];
            }
            return $post;
        }
        $post->post_title   = $data['title'];
        $post->post_content = $data['content'];
        $post->post_excerpt = $data['excerpt'];
        return $post;
    }

    public function preview_hide_admin_bar( $show ) {
        return self::preview_payload() ? false : $show;
    }

    /** No caching, no indexing, no referrer, and allow the editor to show it in a frame. */
    public function preview_headers() {
        if ( ! self::preview_payload() ) {
            return;
        }
        header_remove( 'X-Frame-Options' );
        header( 'Cache-Control: no-store, private, max-age=0' );
        header( 'Referrer-Policy: no-referrer' );
        header( 'X-Robots-Tag: noindex, nofollow' );
    }

    // ------------------------------------------------------------------ page templates

    /** Templates a page can use: classic theme page templates plus block theme custom templates. */
    private static function page_templates() {
        $out   = array();
        $theme = wp_get_theme();
        foreach ( (array) $theme->get_page_templates( null, 'page' ) as $file => $name ) {
            $out[] = array( 'slug' => (string) $file, 'name' => (string) $name );
        }
        if ( function_exists( 'wp_is_block_theme' ) && wp_is_block_theme() && function_exists( 'get_block_templates' ) ) {
            foreach ( get_block_templates( array( 'post_type' => 'page' ), 'wp_template' ) as $tpl ) {
                $already = in_array( (string) $tpl->slug, wp_list_pluck( $out, 'slug' ), true );
                if ( ! $already && ( ! empty( $tpl->is_custom ) || ( isset( $tpl->post_types ) && in_array( 'page', (array) $tpl->post_types, true ) ) ) ) {
                    $out[] = array( 'slug' => (string) $tpl->slug, 'name' => (string) ( $tpl->title ? $tpl->title : $tpl->slug ) );
                }
            }
        }
        return $out;
    }

    // ------------------------------------------------------------------ theme styles

    /** Block styles the editor canvas needs (the editor's own blocks only). */
    const STYLE_BLOCKS = array( 'paragraph', 'heading', 'list', 'quote', 'separator', 'image', 'table', 'columns', 'column', 'group', 'cover', 'buttons', 'button', 'embed', 'pullquote', 'code', 'details', 'gallery', 'verse', 'preformatted', 'spacer' );
    const MAX_CSS      = 400000;

    /**
     * The site's own look for the editor canvas: theme.json global styles, font faces, the core
     * block styles for the blocks the editor uses, and a classic theme's editor stylesheets.
     * Returned as text so the browser never fetches stylesheets cross-origin.
     */
    public function styles() {
        $sheets = array();
        if ( function_exists( 'wp_get_global_stylesheet' ) ) {
            $sheets[] = array( 'id' => 'global', 'css' => (string) wp_get_global_stylesheet(), 'base' => home_url( '/' ) );
        }
        if ( function_exists( 'wp_print_font_faces' ) ) {
            ob_start();
            wp_print_font_faces();
            $fonts = (string) ob_get_clean();
            $fonts = preg_replace( '#</?style[^>]*>#i', '', $fonts );
            $sheets[] = array( 'id' => 'fonts', 'css' => $fonts, 'base' => home_url( '/' ) );
        }
        $blocks_css = '';
        foreach ( self::STYLE_BLOCKS as $block ) {
            $file = ABSPATH . WPINC . '/blocks/' . $block . '/style.min.css';
            if ( is_readable( $file ) ) {
                $blocks_css .= (string) file_get_contents( $file ) . "\n"; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local core file.
            }
        }
        $sheets[] = array( 'id' => 'blocks', 'css' => $blocks_css, 'base' => includes_url( 'blocks/' ) );

        // Classic themes describe their editor look with add_editor_style(); read only files inside the theme.
        if ( function_exists( 'get_editor_stylesheets' ) && ! ( function_exists( 'wp_is_block_theme' ) && wp_is_block_theme() ) ) {
            $roots = array(
                get_stylesheet_directory_uri() => get_stylesheet_directory(),
                get_template_directory_uri()   => get_template_directory(),
            );
            foreach ( (array) get_editor_stylesheets() as $url ) {
                $clean = strtok( $url, '?' );
                foreach ( $roots as $root_url => $root_dir ) {
                    if ( 0 !== strpos( $clean, $root_url . '/' ) ) {
                        continue;
                    }
                    $path = realpath( $root_dir . substr( $clean, strlen( $root_url ) ) );
                    if ( $path && 0 === strpos( $path, realpath( $root_dir ) ) && '.css' === substr( $path, -4 ) && is_readable( $path ) ) {
                        $sheets[] = array( 'id' => 'editor-style', 'css' => (string) file_get_contents( $path ), 'base' => $clean ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- theme file inside the theme directory.
                    }
                    break;
                }
            }
        }

        // Browsers only load cross-origin fonts with CORS headers, which most servers do not send
        // for static files: point font URLs inside wp-content at the font route instead.
        foreach ( $sheets as $i => $sheet ) {
            $sheets[ $i ]['css'] = self::route_fonts( $sheet['css'], $sheet['base'] );
        }

        // Cap the total size. The core block styles come first in the budget (small, and the canvas
        // breaks without them), then theme.json and fonts, then a classic theme's editor stylesheets;
        // the order of the returned sheets is unchanged.
        $rank = array( 'blocks' => 0, 'global' => 1, 'fonts' => 2 );
        $keys = array_keys( $sheets );
        usort( $keys, function ( $a, $b ) use ( $sheets, $rank ) {
            $ra = isset( $rank[ $sheets[ $a ]['id'] ] ) ? $rank[ $sheets[ $a ]['id'] ] : 3;
            $rb = isset( $rank[ $sheets[ $b ]['id'] ] ) ? $rank[ $sheets[ $b ]['id'] ] : 3;
            return $ra === $rb ? $a - $b : $ra - $rb;
        } );
        $total = 0;
        foreach ( $keys as $i ) {
            $total += strlen( $sheets[ $i ]['css'] );
            if ( $total > self::MAX_CSS ) {
                $sheets[ $i ]['css'] = '';
            }
        }

        $palette = array();
        $layout  = array();
        if ( function_exists( 'wp_get_global_settings' ) ) {
            $pal = wp_get_global_settings( array( 'color', 'palette' ) );
            // A theme palette replaces the default one, as in the block editor; user (custom) colours are added.
            $origins = ! empty( $pal['theme'] ) ? array( 'theme', 'custom' ) : array( 'default', 'custom' );
            foreach ( $origins as $origin ) {
                foreach ( ( isset( $pal[ $origin ] ) && is_array( $pal[ $origin ] ) ) ? $pal[ $origin ] : array() as $c ) {
                    if ( isset( $c['slug'], $c['color'] ) ) {
                        $palette[] = array( 'slug' => (string) $c['slug'], 'color' => (string) $c['color'], 'name' => isset( $c['name'] ) ? (string) $c['name'] : (string) $c['slug'] );
                    }
                }
            }
            $l      = wp_get_global_settings( array( 'layout' ) );
            $layout = array(
                'content' => isset( $l['contentSize'] ) ? (string) $l['contentSize'] : '',
                'wide'    => isset( $l['wideSize'] ) ? (string) $l['wideSize'] : '',
            );
        }

        return rest_ensure_response( array(
            'sheets'         => $sheets,
            'palette'        => $palette,
            'layout'         => $layout,
            'is_block_theme' => function_exists( 'wp_is_block_theme' ) && wp_is_block_theme(),
        ) );
    }

    const FONT_TYPES = array( 'woff2' => 'font/woff2', 'woff' => 'font/woff', 'ttf' => 'font/ttf', 'otf' => 'font/otf' );

    private static function route_fonts( $css, $base ) {
        $content = content_url( '/' );
        return preg_replace_callback(
            '#url\(\s*([\'"]?)([^\'")]+\.(?:woff2|woff|ttf|otf))(\?[^\'")]*)?\1\s*\)#i',
            function ( $m ) use ( $content, $base ) {
                $url = $m[2];
                if ( ! preg_match( '#^(https?:)?//#i', $url ) ) {
                    $url = WP_Http::make_absolute_url( $url, $base );
                }
                $url = preg_replace( '#^//#', ( is_ssl() ? 'https://' : 'http://' ), $url );
                if ( 0 !== strpos( $url, $content ) ) {
                    return $m[0];
                }
                $rel = substr( $url, strlen( $content ) );
                $args = array( 'rest_route' => '/' . self::NAMESPACE_V1 . '/editor/font', 'f' => rawurlencode( $rel ) );
                if ( function_exists( 'wp_create_nonce' ) ) {
                    $args['_wpnonce'] = wp_create_nonce( 'wp_rest' );
                }
                return 'url(' . add_query_arg( $args, home_url( '/' ) ) . ')';
            },
            (string) $css
        );
    }

    /** Streams one font file from wp-content with CORS headers. */
    public function font( $request ) {
        $rel  = rawurldecode( (string) $request->get_param( 'f' ) );
        $path = realpath( WP_CONTENT_DIR . '/' . ltrim( $rel, '/' ) );
        $root = realpath( WP_CONTENT_DIR );
        $ext  = $path ? strtolower( pathinfo( $path, PATHINFO_EXTENSION ) ) : '';
        if ( ! $path || ! $root || 0 !== strpos( $path, $root . DIRECTORY_SEPARATOR ) || ! isset( self::FONT_TYPES[ $ext ] ) || ! is_readable( $path ) ) {
            return new WP_Error( 'editor_not_found', 'Font not found.', array( 'status' => 404 ) );
        }
        $allowed = false;
        $font_base = function_exists( 'wp_get_font_dir' ) ? wp_get_font_dir()['path'] : WP_CONTENT_DIR . '/fonts';
        foreach ( array( get_theme_root(), $font_base ) as $dir ) {
            $dir = realpath( $dir );
            if ( $dir && 0 === strpos( $path, $dir . DIRECTORY_SEPARATOR ) ) {
                $allowed = true;
                break;
            }
        }
        if ( ! $allowed ) {
            return new WP_Error( 'editor_forbidden', 'Access to this font directory is not allowed.', array( 'status' => 403 ) );
        }
        header( 'Content-Type: ' . self::FONT_TYPES[ $ext ] );
        header( 'Access-Control-Allow-Origin: *' );
        header( 'Cache-Control: public, max-age=86400' );
        header( 'Content-Length: ' . filesize( $path ) );
        // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_readfile -- streams a public font file inside wp-content.
        readfile( $path );
        exit;
    }

    /** Image upload into the media library, as the current user. */
    public function upload_media( $request ) {
        if ( ! current_user_can( 'upload_files' ) ) {
            return new WP_Error( 'editor_cannot_upload', 'This WordPress account cannot upload images.', array( 'status' => 403 ) );
        }
        if ( self::rate_limited() ) {
            return new WP_Error( 'editor_rate_limited', 'Too many saves in a short time. Wait a few minutes and try again.', array( 'status' => 429 ) );
        }
        $files = $request->get_file_params();
        if ( empty( $files['file'] ) || ! empty( $files['file']['error'] ) ) {
            return new WP_Error( 'editor_no_file', 'No image was received.', array( 'status' => 400 ) );
        }
        if ( (int) $files['file']['size'] > self::MAX_UPLOAD ) {
            return new WP_Error( 'editor_too_large', 'Images can be up to 10 MB.', array( 'status' => 413 ) );
        }
        $check = wp_check_filetype_and_ext( $files['file']['tmp_name'], $files['file']['name'] );
        if ( empty( $check['type'] ) || ! in_array( $check['type'], self::UPLOAD_MIMES, true ) ) {
            return new WP_Error( 'editor_bad_type', 'Only JPEG, PNG, GIF, WebP and AVIF images can be uploaded.', array( 'status' => 415 ) );
        }
        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';
        require_once ABSPATH . 'wp-admin/includes/image.php';
        $_FILES['copyroom_upload'] = $files['file']; // phpcs:ignore WordPress.Security.NonceVerification.Missing -- authenticated by the REST nonce and permission(); media_handle_upload() reads $_FILES.
        $post_id = (int) $request->get_param( 'post_id' );
        if ( $post_id && ! current_user_can( 'edit_post', $post_id ) ) {
            $post_id = 0;
        }
        $id = media_handle_upload( 'copyroom_upload', $post_id, array(), array( 'test_form' => false ) );
        unset( $_FILES['copyroom_upload'] );
        if ( is_wp_error( $id ) ) {
            return new WP_Error( 'editor_upload_failed', $id->get_error_message(), array( 'status' => 500 ) );
        }
        $alt = sanitize_text_field( (string) $request->get_param( 'alt' ) );
        if ( '' !== $alt ) {
            update_post_meta( $id, '_wp_attachment_image_alt', $alt );
        }
        $large = wp_get_attachment_image_src( $id, 'large' );
        return new WP_REST_Response( array(
            'id'        => (int) $id,
            'url'       => $large ? $large[0] : wp_get_attachment_url( $id ),
            'size_slug' => $large ? 'large' : 'full',
            'full_url'  => wp_get_attachment_url( $id ),
            'alt'       => $alt,
        ), 201 );
    }

    private static function sideload_rate_limited() {
        $user_id = get_current_user_id();
        if ( ! $user_id ) {
            return false;
        }
        $key = 'copyroom_sideload_rate_' . $user_id;
        $cnt = (int) get_transient( $key );
        if ( $cnt >= 60 ) {
            return true;
        }
        set_transient( $key, $cnt + 1, 10 * MINUTE_IN_SECONDS );
        return false;
    }

    /** Whether an image may be fetched from this host (the Google hosts, or what the copyroom_editor_sideload_hosts filter lists). */
    private static function sideload_host_allowed( $host ) {
        $allowed_hosts = apply_filters( 'copyroom_editor_sideload_hosts', array(
            'googleusercontent' . '.com',
            'docs.google.com',
            'drive.google.com',
        ) );
        foreach ( (array) $allowed_hosts as $allowed ) {
            if ( '' !== $host && ( $host === $allowed || ( substr( $host, -strlen( '.' . $allowed ) ) === '.' . $allowed ) ) ) {
                return true;
            }
        }
        return false;
    }

    /**
     * Downloads the image to a temporary file: private addresses are refused (wp_safe_remote_get), at most 15 MB is read, and the
     * address the download ended on, after any redirects, must be an allowed https host too.
     *
     * @return string|WP_Error Path of the temporary file.
     */
    private static function sideload_download( $url ) {
        $tmp = wp_tempnam( $url );
        if ( ! $tmp ) {
            return new WP_Error( 'editor_download_failed', 'Could not download image: no temporary file.', array( 'status' => 500 ) );
        }
        $res = wp_safe_remote_get( $url, array(
            'timeout'             => 15,
            'redirection'         => 3,
            'stream'              => true,
            'filename'            => $tmp,
            'limit_response_size' => self::SIDELOAD_MAX_BYTES,
        ) );
        if ( is_wp_error( $res ) ) {
            wp_delete_file( $tmp );
            return new WP_Error( 'editor_download_failed', 'Could not download image: ' . $res->get_error_message(), array( 'status' => 502 ) );
        }
        if ( 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
            wp_delete_file( $tmp );
            return new WP_Error( 'editor_download_failed', 'Could not download image: the server did not return the picture.', array( 'status' => 502 ) );
        }
        $final = $url;
        if ( isset( $res['http_response'] ) && is_object( $res['http_response'] ) && method_exists( $res['http_response'], 'get_response_object' ) ) {
            $object = $res['http_response']->get_response_object();
            if ( is_object( $object ) && ! empty( $object->url ) ) {
                $final = (string) $object->url;
            }
        }
        $final_parts = wp_parse_url( $final );
        if ( empty( $final_parts['scheme'] ) || 'https' !== strtolower( $final_parts['scheme'] ) || ! self::sideload_host_allowed( strtolower( isset( $final_parts['host'] ) ? $final_parts['host'] : '' ) ) ) {
            wp_delete_file( $tmp );
            return new WP_Error( 'editor_host_not_allowed', 'Image host is not in the allowed import list.', array( 'status' => 403 ) );
        }
        return $tmp;
    }

    /** Sideload an external image (e.g. from Google Docs or external URL) into the WordPress Media Library. */
    public function sideload_media( $request ) {
        if ( ! current_user_can( 'upload_files' ) ) {
            return new WP_Error( 'editor_cannot_upload', 'This WordPress account cannot upload images.', array( 'status' => 403 ) );
        }
        if ( self::sideload_rate_limited() ) {
            return new WP_Error( 'editor_rate_limited', 'Too many image imports in a short time. Wait a few minutes and try again.', array( 'status' => 429 ) );
        }
        $url = trim( (string) $request->get_param( 'url' ) );
        if ( empty( $url ) || ! wp_http_validate_url( $url ) ) {
            return new WP_Error( 'editor_bad_url', 'A valid HTTP(S) image URL is required.', array( 'status' => 400 ) );
        }
        $parsed = wp_parse_url( $url );
        if ( empty( $parsed['scheme'] ) || 'https' !== strtolower( $parsed['scheme'] ) ) {
            return new WP_Error( 'editor_https_required', 'Only HTTPS URLs can be imported.', array( 'status' => 400 ) );
        }
        $host = strtolower( isset( $parsed['host'] ) ? $parsed['host'] : '' );
        // Hosts an editor may paste images from (Google Docs). The image is downloaded once into the Media Library; nothing is loaded from these hosts on the front end.
        if ( ! self::sideload_host_allowed( $host ) ) {
            return new WP_Error( 'editor_host_not_allowed', 'Image host is not in the allowed import list.', array( 'status' => 403 ) );
        }

        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/media.php';
        require_once ABSPATH . 'wp-admin/includes/image.php';

        $tmp = self::sideload_download( $url );
        if ( is_wp_error( $tmp ) ) {
            return $tmp;
        }
        $size = filesize( $tmp );
        if ( $size > self::MAX_UPLOAD ) {
            wp_delete_file( $tmp );
            return new WP_Error( 'editor_too_large', 'Images can be up to 10 MB.', array( 'status' => 413 ) );
        }
        $file_info = wp_check_filetype_and_ext( $tmp, basename( isset( $parsed['path'] ) ? $parsed['path'] : 'image.jpg' ) );
        $mime = $file_info['type'];
        if ( empty( $mime ) || ! in_array( $mime, self::UPLOAD_MIMES, true ) ) {
            $img_info = @getimagesize( $tmp ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged -- getimagesize() warns on a file that is not an image; the result is checked right below.
            if ( ! empty( $img_info['mime'] ) && in_array( $img_info['mime'], self::UPLOAD_MIMES, true ) ) {
                $mime = $img_info['mime'];
            }
        }
        if ( empty( $mime ) || ! in_array( $mime, self::UPLOAD_MIMES, true ) ) {
            wp_delete_file( $tmp );
            return new WP_Error( 'editor_bad_type', 'Only JPEG, PNG, GIF, WebP and AVIF images can be imported.', array( 'status' => 415 ) );
        }

        $ext_map = array(
            'image/jpeg' => 'jpg',
            'image/png'  => 'png',
            'image/gif'  => 'gif',
            'image/webp' => 'webp',
            'image/avif' => 'avif',
        );
        $ext = isset( $ext_map[ $mime ] ) ? $ext_map[ $mime ] : 'jpg';
        $filename = 'imported-' . time() . '-' . wp_generate_password( 6, false ) . '.' . $ext;

        $file_array = array(
            'name'     => $filename,
            'tmp_name' => $tmp,
        );
        $post_id = (int) $request->get_param( 'post_id' );
        if ( $post_id && ! current_user_can( 'edit_post', $post_id ) ) {
            $post_id = 0;
        }
        $id = media_handle_sideload( $file_array, $post_id );
        if ( is_wp_error( $id ) ) {
            wp_delete_file( $tmp );
            return new WP_Error( 'editor_sideload_failed', $id->get_error_message(), array( 'status' => 500 ) );
        }
        $alt = sanitize_text_field( (string) $request->get_param( 'alt' ) );
        if ( '' !== $alt ) {
            update_post_meta( $id, '_wp_attachment_image_alt', $alt );
        }
        $large = wp_get_attachment_image_src( $id, 'large' );
        return new WP_REST_Response( array(
            'id'        => (int) $id,
            'url'       => $large ? $large[0] : wp_get_attachment_url( $id ),
            'size_slug' => $large ? 'large' : 'full',
            'full_url'  => wp_get_attachment_url( $id ),
            'alt'       => $alt,
            'orig_url'  => $url,
        ), 201 );
    }

    /** Fast search of published posts/pages for the link picker (Ctrl+K). */
    public function link_search( $request ) {
        $q = trim( (string) $request->get_param( 'q' ) );
        $raw_types = self::post_types();
        $types     = array_values( array_filter( $raw_types, 'is_post_type_viewable' ) );
        if ( empty( $types ) ) {
            $types = array( 'post', 'page' );
        }
        $args = array(
            'post_type'      => $types,
            'post_status'    => 'publish',
            'posts_per_page' => 15,
            'has_password'   => false,
            'orderby'        => empty( $q ) ? 'date' : 'relevance',
            'order'          => 'DESC',
            'no_found_rows'  => true,
        );
        if ( '' !== $q ) {
            $args['s'] = $q;
        }
        $query = new WP_Query( $args );
        $results = array();
        foreach ( $query->posts as $p ) {
            if ( ! is_post_type_viewable( $p->post_type ) || ! current_user_can( 'read_post', $p->ID ) || post_password_required( $p->ID ) ) {
                continue;
            }
            $title = get_the_title( $p->ID );
            $results[] = array(
                'id'       => (int) $p->ID,
                'type'     => $p->post_type,
                'title'    => '' !== $title ? $title : sprintf( '#%d (Untitled)', $p->ID ),
                'link'     => get_permalink( $p->ID ),
                'date_gmt' => $p->post_date_gmt,
            );
        }
        return rest_ensure_response( array( 'results' => $results ) );
    }

    /**
     * Tags, attribute names and link targets in document order: what kses can remove, without the
     * formatting it also rewrites.
     */
    private static function markup_signature( $html ) {
        $sig = [];
        $p   = new WP_HTML_Tag_Processor( $html );
        while ( $p->next_tag() ) {
            $names = $p->get_attribute_names_with_prefix( '' );
            $names = is_array( $names ) ? $names : [];
            sort( $names );
            $entry = $p->get_tag() . ' ' . implode( ',', $names );
            foreach ( [ 'href', 'src' ] as $url_attr ) {
                $value = $p->get_attribute( $url_attr );
                if ( is_string( $value ) ) {
                    $entry .= ' ' . $url_attr . '=' . $value;
                }
            }
            $sig[] = $entry;
        }
        return $sig;
    }

    /**
     * Parse then serialize the markup with WordPress's own block parser. Markup that does not come
     * back unchanged would be rewritten by WordPress, so the editor refuses to save it.
     */
    public function validate( $request ) {
        $content = (string) $request->get_param( 'content' );
        if ( strlen( $content ) > self::MAX_CONTENT ) {
            return new WP_Error( 'editor_too_large', 'The content is too large to save.', array( 'status' => 413 ) );
        }
        $blocks   = parse_blocks( $content );
        $round    = serialize_blocks( $blocks );
        $registry = WP_Block_Type_Registry::get_instance();
        $unknown  = array();
        $walk     = function ( $list ) use ( &$walk, &$unknown, $registry ) {
            foreach ( $list as $b ) {
                if ( $b['blockName'] && ! $registry->is_registered( $b['blockName'] ) ) {
                    $unknown[ $b['blockName'] ] = true;
                }
                $walk( $b['innerBlocks'] );
            }
        };
        $walk( $blocks );
        $filtered = current_user_can( 'unfiltered_html' ) ? $content : wp_kses_post( $content );
        return rest_ensure_response( array(
            'round_trip'     => $round === $content,
            'unknown_blocks' => array_keys( $unknown ),
            // False when WordPress would remove a tag, attribute or link on save for this user (no
            // unfiltered_html). Formatting-only rewrites (" />", "&gt;") do not count.
            'kses_unchanged' => self::markup_signature( $filtered ) === self::markup_signature( $content ),
        ) );
    }
}
