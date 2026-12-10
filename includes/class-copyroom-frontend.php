<?php
/**
 * Front-end layout for the blocks Copyroom writes.
 *
 * Some themes remove WordPress's block stylesheet to save weight. Then columns, buttons, galleries and covers that look right in the editor
 * show as plain stacked text on the site (and in Copyroom's preview). When the theme has done that, this loads WordPress's own stylesheet
 * for only the blocks the current post really uses. It does nothing when the block stylesheet is already loaded.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Frontend {

	public static function init() {
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue' ), 101 ); // after themes, which usually remove styles at 100
		add_filter( 'render_block', array( __CLASS__, 'on_render' ), 10, 2 );   // also covers content that is not the saved post, such as Copyroom's preview
	}

	public static function enqueue() {
		if ( ! is_singular() || ! apply_filters( 'copyroom_frontend_block_styles', true ) || wp_style_is( 'wp-block-library', 'enqueued' ) ) {
			return;
		}
		$post = get_queried_object();
		if ( ! $post instanceof WP_Post || ! has_blocks( $post->post_content ) ) {
			return;
		}
		foreach ( self::block_names( parse_blocks( $post->post_content ) ) as $name ) {
			self::enqueue_block_style( substr( $name, 5 ) );
		}
	}

	/** Safety net while a block renders: a block the head scan did not see still gets its stylesheet (WordPress prints it in the footer). */
	public static function on_render( $content, $block ) {
		if ( ! empty( $block['blockName'] ) && 0 === strpos( $block['blockName'], 'core/' ) && ! is_admin() && ! wp_style_is( 'wp-block-library', 'enqueued' ) && apply_filters( 'copyroom_frontend_block_styles', true ) ) {
			self::enqueue_block_style( substr( $block['blockName'], 5 ) );
		}
		return $content;
	}

	/** Loads WordPress's own stylesheet for one core block, from wp-includes (the same file the block library uses). */
	private static function enqueue_block_style( $slug ) {
		if ( ! preg_match( '/^[a-z0-9-]+$/', $slug ) ) {
			return;
		}
		self::enqueue_layout_base();
		$handle = 'copyroom-block-' . $slug;
		if ( ! file_exists( ABSPATH . WPINC . '/blocks/' . $slug . '/style.min.css' ) ) {
			return;
		}
		if ( ! wp_style_is( $handle, 'registered' ) ) {
			wp_register_style( $handle, includes_url( 'blocks/' . $slug . '/style.css' ), array(), get_bloginfo( 'version' ) );
			wp_style_add_data( $handle, 'rtl', 'replace' );
			wp_style_add_data( $handle, 'suffix', '.min' );
		}
		wp_enqueue_style( $handle );
	}

	/**
	 * Row and grid layouts (a group set to "row") and the default button look get their base rules from WordPress's global styles. A theme that
	 * removes those leaves flex groups stacked and buttons as plain links, so the few base rules are added here, once, only when the global styles are not loaded.
	 */
	private static function enqueue_layout_base() {
		if ( wp_style_is( 'global-styles', 'enqueued' ) || wp_style_is( 'copyroom-block-layout', 'enqueued' ) ) {
			return;
		}
		wp_register_style( 'copyroom-block-layout', false, array(), COPYROOM_VERSION );
		wp_enqueue_style( 'copyroom-block-layout' );
		wp_add_inline_style( 'copyroom-block-layout', '.is-layout-flex{display:flex;flex-wrap:wrap;align-items:center}.is-layout-flex>:is(*,div){margin:0}.is-layout-grid{display:grid}.is-layout-grid>:is(*,div){margin:0}.wp-block-button__link{display:inline-block;text-decoration:none;cursor:pointer}.wp-block-button__link:where(:not(.has-background)){background-color:#32373c;border-radius:9999px}.wp-block-button__link:where(:not(.has-text-color)){color:#fff}' );
	}

	/** Every core block name used in a parsed block tree, including nested ones. */
	public static function block_names( $blocks, &$seen = array() ) {
		foreach ( $blocks as $b ) {
			if ( ! empty( $b['blockName'] ) && 0 === strpos( $b['blockName'], 'core/' ) ) {
				$seen[ $b['blockName'] ] = true;
			}
			if ( ! empty( $b['innerBlocks'] ) ) {
				self::block_names( $b['innerBlocks'], $seen );
			}
		}
		return array_keys( $seen );
	}
}
