<?php
/**
 * Who may write in Copyroom, and who is sent there from the standard editor.
 *
 * Administrators may always use Copyroom. Everyone else needs an assigned role. Copyroom Pro widens this (single users,
 * draft-only writers) through the `copyroom_user_may_write` filter. What a person may do once inside (publish or only draft, edit
 * others' posts, upload) is never decided here: it is WordPress's own capability check on every request.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Access {

	public static function may_write( $user_id ) {
		$user = get_userdata( (int) $user_id );
		if ( ! $user ) {
			return false;
		}
		if ( user_can( $user, 'manage_options' ) ) {
			return true;
		}
		$s       = Copyroom_Settings::get();
		$allowed = (bool) array_intersect( (array) $s['roles'], (array) $user->roles );
		$allowed = (bool) apply_filters( 'copyroom_user_may_write', $allowed, $user );
		// A role that cannot write posts (Subscriber) is never a writer, however it was assigned: WordPress would refuse every save.
		return $allowed && user_can( $user, 'edit_posts' );
	}

	/** True when this user is sent to Copyroom from the standard editor. */
	public static function should_redirect( $user_id ) {
		$s    = Copyroom_Settings::get();
		$user = get_userdata( (int) $user_id );
		if ( ! $user || empty( $s['redirect'] ) ) {
			return false;
		}
		$is_admin = user_can( $user, 'manage_options' );
		if ( $is_admin ) {
			$yes = ! empty( $s['admin_redirect'] );
		} else {
			$yes = self::may_write( $user_id );
		}
		return (bool) apply_filters( 'copyroom_should_redirect', $yes, $user );
	}

	/**
	 * The visitor's IP address, for rate limits and logs. It is REMOTE_ADDR, the address that connected to this server, unless
	 * that address is listed by the `copyroom_trusted_proxies` filter (exact addresses of your own load balancer or CDN). Then the
	 * right-most address in X-Forwarded-For that is not itself a trusted proxy is used. A forwarded header from anyone else is never trusted.
	 *
	 * @param array|null $server Request values; defaults to $_SERVER (a parameter so it can be tested).
	 * @return string A valid IP address, or an empty string.
	 */
	public static function client_ip( $server = null ) {
		$server = null === $server ? $_SERVER : (array) $server; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- each value is validated as an IP address below.
		$remote = isset( $server['REMOTE_ADDR'] ) ? trim( (string) $server['REMOTE_ADDR'] ) : '';
		$remote = false !== filter_var( $remote, FILTER_VALIDATE_IP ) ? $remote : '';
		$trusted = array_map( 'strval', (array) apply_filters( 'copyroom_trusted_proxies', array() ) );
		if ( '' === $remote || ! $trusted || ! in_array( $remote, $trusted, true ) || empty( $server['HTTP_X_FORWARDED_FOR'] ) ) {
			return $remote;
		}
		$chain = array_map( 'trim', explode( ',', (string) $server['HTTP_X_FORWARDED_FOR'] ) );
		for ( $i = count( $chain ) - 1; $i >= 0; $i-- ) {
			if ( false === filter_var( $chain[ $i ], FILTER_VALIDATE_IP ) ) {
				return $remote; // A malformed entry: do not guess.
			}
			if ( ! in_array( $chain[ $i ], $trusted, true ) ) {
				return $chain[ $i ];
			}
		}
		return $remote;
	}
}
