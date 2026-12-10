<?php
/**
 * Table width on the site: the editor can make a table take 75, 66, 50, 33 or 25 percent of the content column. It saves this as
 * a class on the normal table block (wpwarden-w-N), so the post stays plain WordPress markup. These few rules are printed only
 * on pages that show such a table. (Copyroom Pro ships the same rules in its table stylesheet; printing both does no harm.)
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Table_Width {

	const HANDLE = 'copyroom-table-width';

	public static function init() {
		add_filter( 'render_block_core/table', array( __CLASS__, 'maybe_style' ), 10, 1 );
	}

	public static function css() {
		return '.wp-block-table.wpwarden-w-75{width:75%}.wp-block-table.wpwarden-w-66{width:66.66%}.wp-block-table.wpwarden-w-50{width:50%}.wp-block-table.wpwarden-w-33{width:33.33%}.wp-block-table.wpwarden-w-25{width:25%}.wp-block-table[class*="wpwarden-w-"]>table{width:100%}.wp-block-table[class*="wpwarden-w-"].aligncenter{margin-left:auto;margin-right:auto}@media (max-width:600px){.wp-block-table[class*="wpwarden-w-"]{width:100%}}';
	}

	public static function maybe_style( $html ) {
		if ( ! is_string( $html ) || false === strpos( $html, 'wpwarden-w-' ) || is_admin() || is_feed() || wp_style_is( self::HANDLE, 'enqueued' ) ) {
			return $html;
		}
		$tags = new WP_HTML_Tag_Processor( $html );
		if ( $tags->next_tag( 'figure' ) && preg_match( '/(^|\s)wpwarden-w-(25|33|50|66|75)(\s|$)/', (string) $tags->get_attribute( 'class' ) ) ) {
			wp_register_style( self::HANDLE, false, array(), COPYROOM_VERSION );
			wp_enqueue_style( self::HANDLE );
			wp_add_inline_style( self::HANDLE, self::css() );
		}
		return $html;
	}
}
