<?php
/**
 * Which parts of the editor are switched on.
 *
 * The free plugin has the editor, drafts and publishing, and (when Elementor is active) text editing of Elementor pages. The other
 * names below are features of Copyroom Pro, a separate plugin: the free plugin contains no code for them, and lists them only so the
 * editor knows they are not there. Copyroom Pro reports them through the `copyroom_features` filter.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Features {

	/** Feature name => the integer the editor reads (0 off, 1 on). */
	public static function all() {
		$features = array(
			'elementor_text'     => 0,
			'interactive_tables' => 0,
			'schedule'           => 0,
			'review'             => 0,
			'revisions'          => 0,
			'seo'                => 0,
			'ai'                 => 0,
			'autosave'           => 0,
			'branding'           => 0,
			'login_page'         => 0,
			'assign_users'       => 0,
			'design_tools'       => 0,
			'writer_signature'   => 0,
		);
		$settings = class_exists( 'Copyroom_Settings' ) ? Copyroom_Settings::get() : array( 'elementor_text' => 1 );
		if ( ! empty( $settings['elementor_text'] ) && class_exists( 'Copyroom_Elementor_Text' ) && Copyroom_Elementor_Text::is_active() ) {
			$features['elementor_text'] = 1;
		}
		$filtered = apply_filters( 'copyroom_features', $features );
		$out      = array();
		foreach ( $features as $name => $default ) {
			$out[ $name ] = ! empty( $filtered[ $name ] ) ? 1 : 0;
		}
		return $out;
	}

	public static function enabled( $name ) {
		$all = self::all();
		return ! empty( $all[ $name ] );
	}

	public static function is_pro() {
		return (bool) apply_filters( 'copyroom_is_pro', false );
	}
}
