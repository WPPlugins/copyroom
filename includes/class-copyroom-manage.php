<?php
/**
 * The Copyroom dashboard's own REST routes (copyroom/v1/manage/*): a sortable, searchable list of posts, bulk status and
 * category changes, and the settings. These routes belong to the Copyroom dashboard, not to the editor routes.
 *
 * Settings read and write the same options as Copyroom > Settings in wp-admin, through the same sanitising, so a change made in
 * either place is what the other one shows. Content changes use WordPress's own capability checks for every post.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Manage {

	const STATUSES = array( 'publish', 'draft', 'pending', 'future', 'private', 'trash' );

	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
		add_action( 'rest_api_init', array( __CLASS__, 'register_password_route' ) );
		add_action( 'rest_api_init', array( __CLASS__, 'register_profile_route' ) );
	}

	public static function routes() {
		$ns    = 'copyroom/v1/manage';
		$write = array( __CLASS__, 'may_write' );
		$admin = array( __CLASS__, 'may_admin' );
		register_rest_route( $ns, '/posts', array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'posts' ), 'permission_callback' => $write ) );
		register_rest_route( $ns, '/bulk', array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'bulk' ), 'permission_callback' => $write ) );
		register_rest_route( $ns, '/terms', array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'terms' ), 'permission_callback' => $write ) );
		register_rest_route( $ns, '/settings', array(
			array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'get_settings' ), 'permission_callback' => $admin ),
			array( 'methods' => 'PUT,POST', 'callback' => array( __CLASS__, 'put_settings' ), 'permission_callback' => $admin ),
		) );
	}

	public static function register_password_route() {
		register_rest_route( 'copyroom/v1', '/user/password', array(
			'methods'             => 'POST',
			'callback'            => array( __CLASS__, 'change_password' ),
			'permission_callback' => array( __CLASS__, 'may_change_own_password' ),
		) );
	}

	/** Profile routes: any signed-in user reads and edits only their OWN WordPress profile. */
	public static function register_profile_route() {
		register_rest_route( 'copyroom/v1', '/user/profile', array(
			array(
				'methods'             => 'GET',
				'callback'            => array( __CLASS__, 'get_profile' ),
				'permission_callback' => array( __CLASS__, 'may_change_password' ),
			),
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'update_profile' ),
				'permission_callback' => array( __CLASS__, 'may_change_own_password' ),
			),
		) );
	}

	/** The user's picture address, or '' when the site has switched pictures off (Settings > Discussion > Avatars): no Gravatar address is handed out then. */
	public static function avatar_url( $user_id ) {
		return get_option( 'show_avatars' ) ? (string) get_avatar_url( (int) $user_id, array( 'size' => 192 ) ) : '';
	}

	/** The current user's WordPress profile, also used as the editor boot payload. */
	public static function profile_data() {
		$u = wp_get_current_user();
		return array(
			'name'         => $u->display_name,
			'first_name'   => $u->first_name,
			'last_name'    => $u->last_name,
			'nickname'     => $u->nickname,
			'display_name' => $u->display_name,
			'username'     => $u->user_login,
			'email'        => $u->user_email,
			'website'      => $u->user_url,
			'bio'          => (string) get_user_meta( $u->ID, 'description', true ),
			'avatar'       => self::avatar_url( $u->ID ),
			'role'         => implode( ', ', array_map( function ( $r ) {
				$names = wp_roles()->get_names();
				return isset( $names[ $r ] ) ? translate_user_role( $names[ $r ] ) : $r;
			}, (array) $u->roles ) ),
			'profileUrl'   => get_edit_profile_url(),
		);
	}

	public static function get_profile() {
		return rest_ensure_response( self::profile_data() );
	}

	public static function update_profile( WP_REST_Request $req ) {
		$user   = wp_get_current_user();
		$params = $req->get_json_params();
		$params = is_array( $params ) ? $params : array();
		$str    = function ( $k ) use ( $params ) {
			return isset( $params[ $k ] ) ? (string) $params[ $k ] : '';
		};
		$first    = sanitize_text_field( $str( 'first_name' ) );
		$last     = sanitize_text_field( $str( 'last_name' ) );
		$nickname = sanitize_text_field( $str( 'nickname' ) );
		$display  = sanitize_text_field( $str( 'display_name' ) );
		$website  = esc_url_raw( trim( $str( 'website' ) ), array( 'http', 'https' ) );
		$bio      = sanitize_textarea_field( $str( 'bio' ) );
		$email    = sanitize_email( $str( 'email' ) );
		if ( '' === $nickname ) {
			$nickname = $user->user_login;
		}
		if ( '' === $display ) {
			$display = $user->user_login;
		}
		$args = array(
			'ID'           => $user->ID,
			'first_name'   => $first,
			'last_name'    => $last,
			'display_name' => $display,
			'user_url'     => $website,
		);
		if ( '' !== $str( 'email' ) ) {
			if ( ! is_email( $email ) ) {
				return new WP_Error( 'copyroom_profile_email', __( 'Enter a valid email address.', 'copyroom' ), array( 'status' => 400 ) );
			}
			if ( 0 !== strcasecmp( $email, (string) $user->user_email ) ) {
				// A changed email address is what a password reset goes to, so it needs the current password, like the password form does.
				// This check comes first, so nobody can find out whether an address is registered without knowing the password.
				if ( self::password_limited( $user->ID ) ) {
					return new WP_Error( 'copyroom_password_limited', __( 'Too many wrong passwords. Wait a few minutes and try again.', 'copyroom' ), array( 'status' => 429 ) );
				}
				$current = isset( $params['current_password'] ) ? (string) $params['current_password'] : '';
				if ( '' === $current ) {
					return new WP_Error( 'copyroom_profile_password_needed', __( 'Enter your current password to change your email address.', 'copyroom' ), array( 'status' => 400 ) );
				}
				if ( ! wp_check_password( $current, $user->user_pass, $user->ID ) ) {
					self::count_password_failure( $user->ID );
					return new WP_Error( 'copyroom_password_wrong', __( 'The current password is not correct.', 'copyroom' ), array( 'status' => 403 ) );
				}
				delete_transient( self::password_fail_key( $user->ID ) );
				$other = email_exists( $email );
				if ( $other && (int) $other !== (int) $user->ID ) {
					return new WP_Error( 'copyroom_profile_email_taken', __( 'That email address is already in use.', 'copyroom' ), array( 'status' => 400 ) );
				}
			}
			$args['user_email'] = $email;
		}
		$res = wp_update_user( $args );
		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'copyroom_profile_failed', $res->get_error_message(), array( 'status' => 400 ) );
		}
		update_user_meta( $user->ID, 'nickname', $nickname );
		update_user_meta( $user->ID, 'description', $bio );
		clean_user_cache( $user->ID );
		wp_set_current_user( $user->ID );
		return rest_ensure_response( self::profile_data() );
	}

	/** Any signed-in user may change their OWN password; the current password is still required. */
	public static function may_change_password() {
		return is_user_logged_in() && current_user_can( 'read' );
	}

	/** The password route also honours the extra sign-in check another plugin may add (copyroom_session_ok), like every editor route. */
	public static function may_change_own_password() {
		return is_user_logged_in() && current_user_can( 'read' ) && apply_filters( 'copyroom_session_ok', true, get_current_user_id() );
	}

	const PASSWORD_MAX_FAILURES = 5;   // Wrong current passwords allowed per person ...
	const PASSWORD_WINDOW       = 900; // ... in this many seconds.

	private static function password_fail_key( $user_id ) {
		return 'copyroom_pwfail_' . (int) $user_id;
	}

	/** True when this person already got the current password wrong too often in the last 15 minutes. */
	public static function password_limited( $user_id ) {
		return (int) get_transient( self::password_fail_key( $user_id ) ) >= self::PASSWORD_MAX_FAILURES;
	}

	public static function count_password_failure( $user_id ) {
		$key = self::password_fail_key( $user_id );
		set_transient( $key, (int) get_transient( $key ) + 1, self::PASSWORD_WINDOW );
	}

	public static function change_password( WP_REST_Request $req ) {
		$user    = wp_get_current_user();
		if ( self::password_limited( $user->ID ) ) {
			return new WP_Error( 'copyroom_password_limited', __( 'Too many wrong passwords. Wait a few minutes and try again.', 'copyroom' ), array( 'status' => 429 ) );
		}
		$params  = $req->get_json_params();
		$params  = is_array( $params ) ? $params : array();
		$current = isset( $params['current'] ) ? (string) $params['current'] : '';
		$new     = isset( $params['new'] ) ? (string) $params['new'] : '';
		$confirm = isset( $params['confirm'] ) ? (string) $params['confirm'] : '';
		if ( '' === $current || '' === $new ) {
			return new WP_Error( 'copyroom_password_missing', __( 'Enter your current and new password.', 'copyroom' ), array( 'status' => 400 ) );
		}
		if ( ! wp_check_password( $current, $user->user_pass, $user->ID ) ) {
			self::count_password_failure( $user->ID );
			return new WP_Error( 'copyroom_password_wrong', __( 'The current password is not correct.', 'copyroom' ), array( 'status' => 403 ) );
		}
		if ( $new !== $confirm ) {
			return new WP_Error( 'copyroom_password_mismatch', __( 'The new passwords do not match.', 'copyroom' ), array( 'status' => 400 ) );
		}
		if ( strlen( $new ) < 8 ) {
			return new WP_Error( 'copyroom_password_short', __( 'Use at least 8 characters.', 'copyroom' ), array( 'status' => 400 ) );
		}
		if ( $new === $current ) {
			return new WP_Error( 'copyroom_password_same', __( 'The new password must differ from the current one.', 'copyroom' ), array( 'status' => 400 ) );
		}
		delete_transient( self::password_fail_key( $user->ID ) );
		wp_set_password( $new, $user->ID );
		// wp_set_password() ends every session; keep this browser signed in.
		wp_set_auth_cookie( $user->ID, true );
		wp_set_current_user( $user->ID );
		return rest_ensure_response( array( 'ok' => true ) );
	}

	public static function may_write() {
		return is_user_logged_in() && current_user_can( 'edit_posts' ) && Copyroom_Access::may_write( get_current_user_id() ) && apply_filters( 'copyroom_session_ok', true, get_current_user_id() );
	}

	public static function may_admin() {
		return is_user_logged_in() && current_user_can( 'manage_options' );
	}

	/** The content types the dashboard lists: the same set the editor opens. */
	private static function types() {
		return Copyroom_Editor_API::post_types();
	}

	/** Same rule as the editor's own list: 'elementor', 'divi' or '' (pages from a page builder are not edited as blocks). */
	private static function builder_of( $post ) {
		if ( 'builder' === get_post_meta( $post->ID, '_elementor_edit_mode', true ) ) {
			return 'elementor';
		}
		if ( 'on' === get_post_meta( $post->ID, '_et_pb_use_builder', true ) ) {
			return 'divi';
		}
		return '';
	}

	private static function type_of( $req ) {
		$type = sanitize_key( (string) $req->get_param( 'type' ) );
		return in_array( $type, self::types(), true ) ? $type : 'post';
	}

	/** The first hierarchical taxonomy of a type (categories for posts), or ''. */
	private static function tax_of( $type ) {
		foreach ( get_object_taxonomies( $type, 'objects' ) as $name => $tax ) {
			if ( $tax->hierarchical && $tax->show_ui && current_user_can( $tax->cap->assign_terms ) ) {
				return $name;
			}
		}
		return '';
	}

	private static function author_limit( $type ) {
		$obj = get_post_type_object( $type );
		return $obj && current_user_can( $obj->cap->edit_others_posts ) ? 0 : get_current_user_id();
	}

	/* ------------------------------------------------------------ list */

	public static function posts( WP_REST_Request $req ) {
		$type    = self::type_of( $req );
		$status  = sanitize_key( (string) $req->get_param( 'status' ) );
		$status  = in_array( $status, self::STATUSES, true ) ? $status : '';
		$orderby = sanitize_key( (string) $req->get_param( 'orderby' ) );
		$orderby = in_array( $orderby, array( 'title', 'date', 'modified', 'status', 'author' ), true ) ? $orderby : 'modified';
		$order   = 'asc' === strtolower( (string) $req->get_param( 'order' ) ) ? 'ASC' : 'DESC';
		$per     = max( 5, min( 100, (int) $req->get_param( 'per_page' ) ?: 20 ) );
		$page    = max( 1, (int) $req->get_param( 'page' ) );
		$tax     = self::tax_of( $type );
		$only    = self::author_limit( $type );

		$base = array( 'post_type' => $type, 'no_found_rows' => false, 'ignore_sticky_posts' => true );
		if ( $only ) {
			$base['author'] = $only;
		}
		$search = trim( (string) $req->get_param( 'search' ) );
		if ( '' !== $search ) {
			$base['s'] = $search;
		}
		$cat = (int) $req->get_param( 'category' );
		if ( $cat && $tax ) {
			$base['tax_query'] = array( array( 'taxonomy' => $tax, 'field' => 'term_id', 'terms' => array( $cat ) ) ); // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query -- a filter the writer chose.
		}

		// Counts per status for the filter chips (same search and category, so the numbers match what the list would show).
		$counts = array( 'all' => 0 );
		foreach ( self::STATUSES as $s ) {
			$q = new WP_Query( array_merge( $base, array( 'post_status' => $s, 'fields' => 'ids', 'posts_per_page' => 1 ) ) );
			$counts[ $s ] = (int) $q->found_posts;
			if ( 'trash' !== $s ) {
				$counts['all'] += $counts[ $s ];
			}
		}

		$args = array_merge( $base, array(
			'post_status'    => $status ? $status : array( 'publish', 'draft', 'pending', 'future', 'private' ),
			'posts_per_page' => $per,
			'paged'          => $page,
			'order'          => $order,
			'orderby'        => 'status' === $orderby ? 'post_status' : ( 'modified' === $orderby ? 'modified' : $orderby ),
		) );
		$q = new WP_Query( $args );
		$items = array();
		foreach ( $q->posts as $p ) {
			if ( ! current_user_can( 'edit_post', $p->ID ) ) {
				continue;
			}
			$cats = array();
			if ( $tax ) {
				foreach ( (array) wp_get_object_terms( $p->ID, $tax ) as $t ) {
					$cats[] = array( 'id' => (int) $t->term_id, 'name' => $t->name );
				}
			}
			$obj     = get_post_type_object( $p->post_type );
			$items[] = array(
				'id'           => (int) $p->ID,
				'title'        => html_entity_decode( wp_strip_all_tags( get_the_title( $p ) ), ENT_QUOTES, 'UTF-8' ),
				'status'       => $p->post_status,
				'type'         => $p->post_type,
				'slug'         => $p->post_name,
				'author'       => get_the_author_meta( 'display_name', $p->post_author ),
				'modified_gmt' => $p->post_modified_gmt,
				'date_gmt'     => $p->post_date_gmt,
				'categories'   => $cats,
				'builder'      => self::builder_of( $p ),
				'elementor_text' => class_exists( 'Copyroom_Elementor_Text' ) && Copyroom_Features::all()['elementor_text'] ? Copyroom_Elementor_Text::can_open( $p ) : false,
				'view'         => 'publish' === $p->post_status ? get_permalink( $p ) : '',
				'can'          => array(
					'publish' => $obj && current_user_can( $obj->cap->publish_posts ),
					'delete'  => current_user_can( 'delete_post', $p->ID ),
				),
			);
		}
		return rest_ensure_response( array(
			'posts'    => $items,
			'total'    => (int) $q->found_posts,
			'pages'    => (int) $q->max_num_pages,
			'page'     => $page,
			'counts'   => $counts,
			'taxonomy' => $tax,
		) );
	}

	public static function terms( WP_REST_Request $req ) {
		$type = self::type_of( $req );
		$tax  = self::tax_of( $type );
		$out  = array();
		if ( $tax ) {
			foreach ( get_terms( array( 'taxonomy' => $tax, 'hide_empty' => false, 'number' => 500 ) ) as $t ) {
				$out[] = array( 'id' => (int) $t->term_id, 'name' => $t->name, 'parent' => (int) $t->parent, 'count' => (int) $t->count );
			}
		}
		$label = $tax ? get_taxonomy( $tax )->labels->singular_name : '';
		return rest_ensure_response( array( 'taxonomy' => $tax, 'label' => $label, 'terms' => $out ) );
	}

	/* ------------------------------------------------------------ bulk changes */

	/**
	 * Body: { ids: [..], action: 'status'|'terms', status?: 'draft|pending|publish|private|trash|restore',
	 *         mode?: 'set|add|remove', terms?: [..] }. Every post is checked on its own; a refusal for one never blocks the rest.
	 */
	public static function bulk( WP_REST_Request $req ) {
		$b      = $req->get_json_params();
		$b      = is_array( $b ) ? $b : array();
		$ids    = isset( $b['ids'] ) && is_array( $b['ids'] ) ? array_slice( array_values( array_unique( array_map( 'intval', $b['ids'] ) ) ), 0, 100 ) : array();
		$action = isset( $b['action'] ) ? sanitize_key( $b['action'] ) : '';
		if ( ! $ids || ! in_array( $action, array( 'status', 'terms' ), true ) ) {
			return new WP_Error( 'invalid_request', 'Pick at least one item and an action.', array( 'status' => 400 ) );
		}
		$results = array();
		foreach ( $ids as $id ) {
			$p = get_post( $id );
			if ( ! $p || ! in_array( $p->post_type, self::types(), true ) ) {
				$results[] = array( 'id' => $id, 'ok' => false, 'error' => 'not_found' );
				continue;
			}
			if ( ! current_user_can( 'edit_post', $id ) ) {
				$results[] = array( 'id' => $id, 'ok' => false, 'error' => 'forbidden' );
				continue;
			}
			$results[] = 'status' === $action ? self::set_status( $p, isset( $b['status'] ) ? sanitize_key( $b['status'] ) : '' ) : self::set_terms( $p, isset( $b['mode'] ) ? sanitize_key( $b['mode'] ) : 'set', isset( $b['terms'] ) && is_array( $b['terms'] ) ? array_map( 'intval', $b['terms'] ) : array() );
		}
		$ok = count( array_filter( $results, function ( $r ) {
			return $r['ok'];
		} ) );
		return rest_ensure_response( array( 'results' => $results, 'ok' => $ok, 'failed' => count( $results ) - $ok ) );
	}

	private static function set_status( $p, $status ) {
		$obj = get_post_type_object( $p->post_type );
		if ( 'trash' === $status ) {
			if ( ! current_user_can( 'delete_post', $p->ID ) ) {
				return array( 'id' => $p->ID, 'ok' => false, 'error' => 'forbidden' );
			}
			return array( 'id' => $p->ID, 'ok' => (bool) wp_trash_post( $p->ID ) );
		}
		if ( 'restore' === $status ) {
			if ( 'trash' !== $p->post_status ) {
				return array( 'id' => $p->ID, 'ok' => true );
			}
			// WordPress asks for the delete capability to take a post out of the trash, like the Restore link in wp-admin.
			if ( ! current_user_can( 'delete_post', $p->ID ) ) {
				return array( 'id' => $p->ID, 'ok' => false, 'error' => 'forbidden' );
			}
			return array( 'id' => $p->ID, 'ok' => (bool) wp_untrash_post( $p->ID ) );
		}
		if ( ! in_array( $status, array( 'draft', 'pending', 'publish', 'private' ), true ) ) {
			return array( 'id' => $p->ID, 'ok' => false, 'error' => 'invalid_status' );
		}
		if ( in_array( $status, array( 'publish', 'future', 'private' ), true ) && ! ( $obj && current_user_can( $obj->cap->publish_posts ) ) ) {
			return array( 'id' => $p->ID, 'ok' => false, 'error' => 'cannot_publish' );
		}
		if ( apply_filters( 'copyroom_user_is_draft_only', false, get_current_user_id() ) && ! in_array( $status, array( 'draft', 'pending' ), true ) ) {
			return array( 'id' => $p->ID, 'ok' => false, 'error' => 'draft_only' );
		}
		if ( 'trash' === $p->post_status ) {
			if ( ! current_user_can( 'delete_post', $p->ID ) ) {
				return array( 'id' => $p->ID, 'ok' => false, 'error' => 'forbidden' );
			}
			wp_untrash_post( $p->ID );
		}
		$r = wp_update_post( array( 'ID' => $p->ID, 'post_status' => $status ), true );
		return is_wp_error( $r ) ? array( 'id' => $p->ID, 'ok' => false, 'error' => 'update_failed' ) : array( 'id' => $p->ID, 'ok' => true );
	}

	private static function set_terms( $p, $mode, $terms ) {
		$tax = self::tax_of( $p->post_type );
		if ( ! $tax ) {
			return array( 'id' => $p->ID, 'ok' => false, 'error' => 'no_taxonomy' );
		}
		$terms = array_values( array_filter( $terms, function ( $id ) use ( $tax ) {
			return $id > 0 && term_exists( $id, $tax );
		} ) );
		if ( 'set' === $mode && ! $terms && 'category' === $tax ) {
			$terms = array( (int) get_option( 'default_category' ) ); // a post always keeps one category
		}
		if ( 'add' === $mode ) {
			$r = wp_set_object_terms( $p->ID, $terms, $tax, true );
		} elseif ( 'remove' === $mode ) {
			$r = wp_remove_object_terms( $p->ID, $terms, $tax );
			if ( 'category' === $tax && ! wp_get_object_terms( $p->ID, $tax, array( 'fields' => 'ids' ) ) ) {
				wp_set_object_terms( $p->ID, array( (int) get_option( 'default_category' ) ), $tax );
			}
		} else {
			$r = wp_set_object_terms( $p->ID, $terms, $tax, false );
		}
		return is_wp_error( $r ) ? array( 'id' => $p->ID, 'ok' => false, 'error' => 'update_failed' ) : array( 'id' => $p->ID, 'ok' => true );
	}

	/* ------------------------------------------------------------ settings */

	public static function get_settings() {
		$roles = array();
		foreach ( wp_roles()->roles as $slug => $r ) {
			if ( 'administrator' !== $slug ) {
				$roles[] = array( 'slug' => $slug, 'name' => translate_user_role( $r['name'] ) );
			}
		}
		$users = array();
		foreach ( get_users( array( 'number' => 300, 'orderby' => 'display_name', 'fields' => array( 'ID', 'display_name', 'user_login' ) ) ) as $u ) {
			$users[] = array( 'id' => (int) $u->ID, 'name' => $u->display_name, 'login' => $u->user_login );
		}
		$types = array();
		foreach ( get_post_types( array( 'show_ui' => true ), 'objects' ) as $name => $obj ) {
			if ( in_array( $name, array( 'attachment', 'wp_block', 'wp_template', 'wp_template_part', 'wp_navigation', 'wp_global_styles', 'wp_font_family', 'wp_font_face', 'elementor_library', 'e-floating-buttons' ), true ) || ! post_type_supports( $name, 'editor' ) ) {
				continue;
			}
			$types[] = array( 'name' => $name, 'label' => $obj->labels->name );
		}
		$data = array(
			'settings' => Copyroom_Settings::get(),
			'roles'    => $roles,
			'users'    => $users,
			'types'    => $types,
			'is_pro'   => Copyroom_Features::is_pro(),
			'elementor' => class_exists( 'Copyroom_Elementor_Text' ) && Copyroom_Elementor_Text::is_active(),
			'wp_settings_url' => Copyroom_Settings::url(),
		);
		// Copyroom Pro adds its own parts (licence, sign-in page, writing help) here.
		return rest_ensure_response( apply_filters( 'copyroom_manage_settings_get', $data ) );
	}

	public static function put_settings( WP_REST_Request $req ) {
		$b  = $req->get_json_params();
		$b  = is_array( $b ) ? $b : array();
		$in = isset( $b['settings'] ) && is_array( $b['settings'] ) ? $b['settings'] : array();
		// Fields the dashboard did not send keep their stored value: a partial save never switches a setting off.
		$in  = array_merge( Copyroom_Settings::get(), $in );
		$out = Copyroom_Settings::sanitize( $in );
		update_option( Copyroom_Settings::OPTION, $out, false );
		$extra = apply_filters( 'copyroom_manage_settings_save', true, $b );
		if ( is_wp_error( $extra ) ) {
			return $extra;
		}
		return self::get_settings();
	}
}
