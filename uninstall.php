<?php
/**
 * Removes Copyroom's settings when the plugin is deleted. Posts, pages and media are never touched.
 * On a multisite network every site is cleaned.
 *
 * @package Copyroom
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

/** Cleans one site: the settings, the safety copies kept on posts and the temporary counters. */
function copyroom_uninstall_site() {
	global $wpdb;

	delete_option( 'copyroom_settings' );
	delete_option( 'copyroom_first_seen' );
	// The mark on posts that were published from Copyroom.
	delete_post_meta_by_key( '_copyroom_published' );
	// The copies of a post's previous content kept as a safety net when Copyroom saved it.
	delete_post_meta_by_key( '_copyroom_prev_content' );
	delete_post_meta_by_key( '_copyroom_prev_elementor_data' );
	// Temporary counters and preview links (rate limits, wrong-password counts). They expire on their own; this just clears them.
	foreach ( array( 'copyroom_rl_', 'copyroom_prev_', 'copyroom_sideload_', 'copyroom_pwfail_' ) as $prefix ) {
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_' . $prefix ) . '%', $wpdb->esc_like( '_transient_timeout_' . $prefix ) . '%' ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery,WordPress.DB.DirectDatabaseQuery.NoCaching -- one-time cleanup of this plugin's own temporary values.
	}
}

if ( is_multisite() ) {
	$copyroom_sites = get_sites( array( 'fields' => 'ids', 'number' => 0 ) );
	foreach ( $copyroom_sites as $copyroom_site_id ) {
		switch_to_blog( (int) $copyroom_site_id );
		copyroom_uninstall_site();
		restore_current_blog();
	}
} else {
	copyroom_uninstall_site();
}
// Per-person data: when each writer was last active (users are shared by the whole network).
delete_metadata( 'user', 0, 'copyroom_last_active', '', true );
// Whether each person dismissed the Copyroom Pro notice.
delete_metadata( 'user', 0, 'copyroom_upsell_dismissed', '', true );
// What each person answered to the review request.
delete_metadata( 'user', 0, 'copyroom_review_choice', '', true );
