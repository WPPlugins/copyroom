<?php
/**
 * Sections, covers and text alignment on the site, whatever the theme does.
 *
 * Some themes remove WordPress's own block stylesheet (wp-block-library) to save a request, or give headings a fixed colour. A
 * section with a background colour, a cover image with text on top, or a centred heading then looks right in the editor but not
 * on the site: no padding, text not centred, the cover's text not over the image, headings in the theme colour instead of the
 * colour chosen for the section. These few rules repeat what WordPress's block stylesheet does for those blocks (so on a normal
 * theme nothing changes), and make text inside a coloured section or a cover follow that section's colour. They are printed only
 * on pages that show one of these blocks.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Block_Basics {

	const HANDLE = 'copyroom-block-basics';

	public static function init() {
		add_filter( 'render_block', array( __CLASS__, 'maybe_style' ), 10, 1 );
	}

	public static function css() {
		$text = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,cite,dt,dd';
		$dim  = '';
		for ( $i = 0; $i <= 100; $i += 10 ) {
			$dim .= '.wp-block-cover .wp-block-cover__background.has-background-dim-' . $i . '{opacity:' . ( $i / 100 ) . '}';
		}
		return '.has-text-align-left{text-align:left}.has-text-align-center{text-align:center}.has-text-align-right{text-align:right}.has-text-align-justify{text-align:justify}'
			. ':where(.wp-block-group.has-background){padding:1.25em 2.375em}'
			// Block themes: the constrained layout adds has-global-padding, which sets the sides to the theme's root padding (often 0) and
			// beats the zero-specificity rule above. Restore the side padding unless the group has its own padding (inline style).
			. '.wp-block-group.has-background.has-global-padding:not([style*="padding"]){padding-inline:2.375em}'
			. '.wp-block-group.has-text-color :is(' . $text . '){color:inherit}'
			. '.wp-block-cover{position:relative;display:flex;align-items:center;justify-content:center;min-height:430px;padding:1em;box-sizing:border-box;overflow:hidden;overflow:clip;color:#fff}'
			. '.wp-block-cover.is-light{color:#000}'
			. '.wp-block-cover .wp-block-cover__image-background{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;object-fit:cover;border:0;box-shadow:none}'
			. '.wp-block-cover .wp-block-cover__background{position:absolute;inset:0;z-index:1;opacity:.5}'
			. '.wp-block-cover .wp-block-cover__background:not([class*="-background-color"]):not([style*="background"]){background-color:#000}'
			. $dim
			. '.wp-block-cover .wp-block-cover__inner-container{position:relative;z-index:1;width:100%;color:inherit}'
			. '.wp-block-cover .wp-block-cover__inner-container :is(' . $text . '){color:inherit}';
	}

	public static function maybe_style( $html ) {
		if ( ! is_string( $html ) || '' === $html || is_admin() || is_feed() || wp_style_is( self::HANDLE, 'enqueued' ) ) {
			return $html;
		}
		if ( false === strpos( $html, 'has-text-align-' ) && false === strpos( $html, 'wp-block-cover' ) && ! preg_match( '/wp-block-group[^"]*\bhas-(background|text-color)\b/', $html ) ) {
			return $html;
		}
		wp_register_style( self::HANDLE, false, array(), COPYROOM_VERSION );
		wp_enqueue_style( self::HANDLE );
		wp_add_inline_style( self::HANDLE, self::css() );
		return $html;
	}
}
