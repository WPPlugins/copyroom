<?php
/**
 * Task list on the site: the editor saves a checklist as a normal list block with the classes wpwarden-tasklist and
 * wpwarden-task (is-checked when done). This loads the small stylesheet that draws the boxes, only on pages that show one.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Task_List {

	const HANDLE = 'copyroom-task-list';

	public static function init() {
		add_filter( 'render_block_core/list', array( __CLASS__, 'maybe_style' ), 10, 1 );
	}

	public static function maybe_style( $html ) {
		if ( ! is_string( $html ) || false === strpos( $html, 'wpwarden-tasklist' ) || is_admin() || is_feed() || wp_style_is( self::HANDLE, 'enqueued' ) ) {
			return $html;
		}
		wp_enqueue_style( self::HANDLE, COPYROOM_URL . 'assets/css/copyroom.css', array(), COPYROOM_VERSION );
		return $html;
	}
}
