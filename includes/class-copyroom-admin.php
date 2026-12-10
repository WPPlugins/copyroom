<?php
/**
 * Copyroom's admin side: the full-screen editor page, the redirect from the standard editor, the idle time-out.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Admin {

	const PAGE = 'copyroom';

	/** User meta: when the writer last did something in the editor (unix time). Only the editor's own pings set it. */
	const IDLE_META = 'copyroom_last_active';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'in_admin_header', array( __CLASS__, 'quiet_notices' ), 1000 );
		add_action( 'admin_menu', array( __CLASS__, 'name_first_item' ), 99 );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'menu_icon_style' ) );
		add_action( 'load-post-new.php', array( __CLASS__, 'redirect_new' ) );
		add_action( 'load-post.php', array( __CLASS__, 'redirect_edit' ) );
		add_filter( 'post_row_actions', array( __CLASS__, 'row_action' ), 10, 2 );
		add_filter( 'page_row_actions', array( __CLASS__, 'row_action' ), 10, 2 );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
		add_action( 'load-toplevel_page_' . self::PAGE, array( __CLASS__, 'disable_emoji_scripts' ) );
		add_action( 'admin_init', array( __CLASS__, 'enforce_idle' ), 1 );
		add_action( 'wp_ajax_copyroom_idle_ping', array( __CLASS__, 'idle_ping' ) );
		add_filter( 'login_message', array( __CLASS__, 'idle_login_message' ) );
		add_action( 'wp_login', array( __CLASS__, 'reset_idle_on_login' ), 10, 2 );
	}

	/**
	 * True on every Copyroom admin screen (the editor, Settings, Copyroom Pro, Team and the like).
	 */
	private static function on_own_screen() {
		global $plugin_page;
		return isset( $plugin_page ) && is_string( $plugin_page ) && 0 === strpos( $plugin_page, 'copyroom' );
	}

	/**
	 * Keeps other plugins' informational banners (SEO tips, page builder promos, update offers) off Copyroom's own screens.
	 * Never hidden: Copyroom's own notices, WordPress core's own notices (update and maintenance notices, post lock and the like) and any
	 * notice of another plugin that is an error or a warning (or says it is critical or about security). Each other callback is wrapped:
	 * its output is caught, and printed unchanged only when it is one of the kinds that must stay.
	 * Runs after every plugin has added its notices and before WordPress prints them.
	 */
	public static function quiet_notices() {
		static $done = false;
		if ( $done || ! self::on_own_screen() ) {
			return;
		}
		$done = true;
		global $wp_filter;
		foreach ( array( 'admin_notices', 'all_admin_notices', 'user_admin_notices', 'network_admin_notices' ) as $hook ) {
			if ( empty( $wp_filter[ $hook ] ) || ! is_object( $wp_filter[ $hook ] ) ) {
				continue;
			}
			foreach ( $wp_filter[ $hook ]->callbacks as $priority => $callbacks ) {
				foreach ( $callbacks as $item ) {
					if ( self::is_own_callback( $item['function'] ) || self::is_core_callback( $item['function'] ) ) {
						continue;
					}
					remove_action( $hook, $item['function'], $priority );
					add_action( $hook, self::important_only( $item['function'] ), $priority, isset( $item['accepted_args'] ) ? (int) $item['accepted_args'] : 1 );
				}
			}
		}
	}

	/** A callback that runs $fn but prints its output only when it is an error, a warning or looks critical (see is_important_notice). */
	private static function important_only( $fn ) {
		return function () use ( $fn ) {
			ob_start();
			try {
				call_user_func_array( $fn, func_get_args() );
			} finally {
				$html = (string) ob_get_clean();
			}
			if ( self::is_important_notice( $html ) ) {
				echo $html; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- another plugin's own notice, printed exactly as it made it.
			}
		};
	}

	/**
	 * True when notice HTML must stay visible: it carries an error or warning class (notice-error, notice-warning, error, settings-error,
	 * update-nag) or its text speaks of something critical, a security problem or malware. Informational and success notices are not.
	 * When unsure it keeps the notice.
	 */
	private static function is_important_notice( $html ) {
		$html = (string) $html;
		if ( '' === trim( $html ) ) {
			return false;
		}
		if ( preg_match_all( '/\bclass\s*=\s*(?:"([^"]*)"|\'([^\']*)\')/i', $html, $m ) ) {
			$keep = array( 'notice-error', 'notice-warning', 'error', 'settings-error', 'update-nag', 'notice-alt-error' );
			foreach ( array_merge( $m[1], $m[2] ) as $classes ) {
				foreach ( preg_split( '/\s+/', strtolower( trim( (string) $classes ) ) ) as $class ) {
					if ( in_array( $class, $keep, true ) ) {
						return true;
					}
				}
			}
		}
		return 1 === preg_match( '/\b(critical|security|vulnerab\w*|malware|hacked|compromised)\b/i', wp_strip_all_tags( $html ) );
	}

	/** True when a hook callback is WordPress core's own: a function or method defined under wp-admin/ or wp-includes/. */
	private static function is_core_callback( $fn ) {
		try {
			if ( $fn instanceof Closure ) {
				$ref = new ReflectionFunction( $fn );
			} elseif ( is_array( $fn ) && isset( $fn[0], $fn[1] ) ) {
				$ref = new ReflectionMethod( $fn[0], (string) $fn[1] );
			} elseif ( is_string( $fn ) && false !== strpos( $fn, '::' ) ) {
				$parts = explode( '::', $fn, 2 );
				$ref   = new ReflectionMethod( $parts[0], $parts[1] );
			} elseif ( is_string( $fn ) && function_exists( $fn ) ) {
				$ref = new ReflectionFunction( $fn );
			} else {
				return false;
			}
		} catch ( ReflectionException $e ) {
			return false;
		}
		$file = (string) $ref->getFileName();
		if ( '' === $file ) {
			return false;
		}
		$file = wp_normalize_path( $file );
		foreach ( array( 'wp-admin/', ( defined( 'WPINC' ) ? WPINC : 'wp-includes' ) . '/' ) as $dir ) {
			$real = realpath( ABSPATH . $dir ); // Reflection reports real paths; the site may sit behind a symlink.
			$base = wp_normalize_path( false !== $real ? $real : ABSPATH . $dir );
			if ( 0 === strpos( $file, rtrim( $base, '/' ) . '/' ) ) {
				return true;
			}
		}
		return false;
	}

	/** True when a hook callback belongs to Copyroom (a class or function whose name starts with Copyroom or copyroom). */
	private static function is_own_callback( $fn ) {
		if ( is_array( $fn ) && isset( $fn[0] ) ) {
			$class = is_object( $fn[0] ) ? get_class( $fn[0] ) : (string) $fn[0];
			return 0 === stripos( $class, 'copyroom' );
		}
		return is_string( $fn ) && 0 === stripos( $fn, 'copyroom' );
	}

	/** A fresh sign-in starts a fresh idle clock: an old timestamp must not sign the writer straight out again. */
	public static function reset_idle_on_login( $user_login, $user ) {
		unset( $user_login );
		if ( $user && ! empty( $user->ID ) ) {
			delete_user_meta( $user->ID, self::IDLE_META );
		}
	}

	/** A logout URL the editor can open. WordPress returns it HTML-escaped, which turns the nonce parameter into a different name and breaks the sign-out. */
	public static function logout_url( $redirect ) {
		return wp_specialchars_decode( wp_logout_url( $redirect ), ENT_QUOTES );
	}

	/** Records real activity in the editor. Called from the editor script, throttled; WordPress heartbeat never calls it. */
	public static function idle_ping() {
		check_ajax_referer( 'copyroom_idle', 'nonce' );
		if ( ! Copyroom_Access::may_write( get_current_user_id() ) ) {
			wp_send_json_error( null, 403 );
		}
		update_user_meta( get_current_user_id(), self::IDLE_META, time() );
		wp_send_json_success();
	}

	/** Signs a writer out on the server once the idle time-out has passed, also when the editor tab was closed. Runs on every admin request. */
	public static function enforce_idle() {
		$uid = get_current_user_id();
		if ( ! $uid ) {
			return;
		}
		$last = (int) get_user_meta( $uid, self::IDLE_META, true );
		if ( ! $last ) {
			return;
		}
		$minutes = (int) Copyroom_Settings::get()['idle_minutes'];
		if ( $minutes > 0 && time() - $last < $minutes * MINUTE_IN_SECONDS + 2 * MINUTE_IN_SECONDS ) {
			return;
		}
		delete_user_meta( $uid, self::IDLE_META );
		if ( $minutes <= 0 ) {
			return;
		}
		wp_logout();
		wp_safe_redirect( add_query_arg( 'copyroom_idle', '1', wp_login_url() ) );
		exit;
	}

	/** Tells the writer why the login page is showing after an idle sign-out. */
	public static function idle_login_message( $message ) {
		if ( ! isset( $_GET['copyroom_idle'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display only.
			return $message;
		}
		return '<p class="message">' . esc_html__( 'You were signed out after a period without activity. Sign in again to continue.', 'copyroom' ) . '</p>' . $message;
	}

	/**
	 * Keep core's Twemoji script off the editor screen: it swaps emoji for images from s.w.org, which break offline.
	 */
	public static function disable_emoji_scripts() {
		remove_action( 'admin_print_scripts', 'print_emoji_detection_script' );
		remove_action( 'admin_print_styles', 'print_emoji_styles' );
	}

	/** The menu icon is a 40 px picture (sharp on high-density screens); show it at the size WordPress menu icons use. */
	public static function menu_icon_style() {
		wp_add_inline_style( 'admin-menu', '#adminmenu .toplevel_page_' . self::PAGE . ' .wp-menu-image img{width:20px;height:20px;padding:7px 0 0;box-sizing:content-box}' );
	}

	public static function menu() {
		if ( ! Copyroom_Access::may_write( get_current_user_id() ) ) {
			return;
		}
		$brand = self::brand();
		add_menu_page( esc_html( $brand['name'] ), esc_html( $brand['menu_label'] ), 'edit_posts', self::PAGE, array( __CLASS__, 'render' ), $brand['logo'], 30 );
	}

	/**
	 * Once settings pages sit under the Copyroom menu, WordPress adds a first entry that repeats the menu's own name. Call it what it
	 * does. Writers who see only the menu itself (no settings entries) are not affected.
	 */
	public static function name_first_item() {
		global $submenu;
		if ( isset( $submenu[ self::PAGE ][0][2] ) && self::PAGE === $submenu[ self::PAGE ][0][2] ) {
			$submenu[ self::PAGE ][0][0] = __( 'Write', 'copyroom' ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- the standard way to relabel a menu entry.
		}
	}

	/** The name, menu label, logo and accent the editor shows. Extensions answer the filter; Copyroom itself always says Copyroom. */
	public static function brand() {
		$default = array(
			'name'       => 'Copyroom',
			'menu_label' => 'Copyroom',
			'logo'       => COPYROOM_URL . 'assets/img/menu-icon.png?v=' . COPYROOM_VERSION,
			'accent'     => '#2271b1',
		);
		$brand = apply_filters( 'copyroom_brand', $default );
		$brand = is_array( $brand ) ? array_merge( $default, $brand ) : $default;
		foreach ( array( 'name', 'menu_label', 'logo', 'accent' ) as $k ) {
			$brand[ $k ] = is_scalar( $brand[ $k ] ) && '' !== trim( (string) $brand[ $k ] ) ? (string) $brand[ $k ] : $default[ $k ];
		}
		return $brand;
	}

	/** Address of the editor, optionally opening one item or a new one. */
	public static function url( $post_id = 0, $type = 'post', $new = false ) {
		$args = array( 'page' => self::PAGE );
		if ( $post_id ) {
			$args['post'] = (int) $post_id;
		}
		if ( $type && 'post' !== $type ) {
			$args['type'] = sanitize_key( $type );
		}
		if ( $new ) {
			$args['new'] = 1;
		}
		return add_query_arg( $args, admin_url( 'admin.php' ) );
	}

	private static function editable_type( $type ) {
		return in_array( $type, Copyroom_Editor_API::post_types(), true );
	}

	public static function redirect_new() {
		if ( ! Copyroom_Access::should_redirect( get_current_user_id() ) || ! current_user_can( 'edit_posts' ) ) {
			return;
		}
		$type = isset( $_GET['post_type'] ) ? sanitize_key( wp_unslash( $_GET['post_type'] ) ) : 'post'; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a plain navigation, nothing is changed.
		if ( ! self::editable_type( $type ) ) {
			return;
		}
		wp_safe_redirect( self::url( 0, $type, true ) );
		exit;
	}

	public static function redirect_edit() {
		if ( ! Copyroom_Access::should_redirect( get_current_user_id() ) ) {
			return;
		}
		$action = isset( $_GET['action'] ) ? sanitize_key( wp_unslash( $_GET['action'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		$id     = isset( $_GET['post'] ) ? (int) $_GET['post'] : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		if ( 'edit' !== $action || ! $id || ! current_user_can( 'edit_post', $id ) ) {
			return;
		}
		if ( isset( $_GET['classic-editor'] ) || isset( $_GET['copyroom_off'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- the way back to the standard editor.
			return;
		}
		$type = get_post_type( $id );
		if ( ! $type || ! self::editable_type( $type ) ) {
			return;
		}
		wp_safe_redirect( self::url( $id, $type ) );
		exit;
	}

	/** "Edit in Copyroom" next to each post for people who may use it. */
	public static function row_action( $actions, $post ) {
		if ( Copyroom_Access::may_write( get_current_user_id() ) && current_user_can( 'edit_post', $post->ID ) && self::editable_type( $post->post_type ) ) {
			$actions['copyroom'] = '<a href="' . esc_url( self::url( $post->ID, $post->post_type ) ) . '">' . esc_html__( 'Edit in Copyroom', 'copyroom' ) . '</a>';
		}
		return $actions;
	}

	private static function locale_code() {
		$loc = substr( (string) get_user_locale(), 0, 2 );
		return in_array( $loc, array( 'en', 'ar', 'fr', 'de' ), true ) ? $loc : 'en';
	}

	/**
	 * Where the editor script, styles and strings come from. The free plugin ships the free editor. While Copyroom Pro's licence is active it
	 * answers this filter with its own copy (the complete editor), so the free plugin never contains any Pro interface code.
	 *
	 * @return array{dir:string,url:string}
	 */
	private static function edition() {
		$e = apply_filters( 'copyroom_editor_assets', array( 'dir' => COPYROOM_DIR, 'url' => COPYROOM_URL ) );
		return is_array( $e ) && isset( $e['dir'], $e['url'] ) ? $e : array( 'dir' => COPYROOM_DIR, 'url' => COPYROOM_URL );
	}

	private static function strings( $code ) {
		$ed   = self::edition();
		$read = function ( $c ) use ( $ed ) {
			$file = $ed['dir'] . 'assets/locales/' . $c . '.json';
			if ( ! is_readable( $file ) ) {
				return array();
			}
			$json = json_decode( (string) file_get_contents( $file ), true ); // phpcs:ignore WordPressVIPMinimum.Performance.FetchingRemoteData.FileGetContentsUnknown, WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- a file inside this plugin.
			return is_array( $json ) ? $json : array();
		};
		$main = $read( $code );
		$en   = $read( 'en' );
		// A few editor texts need Copyroom's own wording: the header link goes back to WordPress, and the title and the byline name Copyroom.
		$own = array(
			'en' => array( 'backToPortal' => 'Back to WordPress', 'title' => 'Copyroom', 'writingAs' => 'Writing as {name} on {site}' ),
			'fr' => array( 'backToPortal' => 'Retour à WordPress', 'title' => 'Copyroom', 'writingAs' => 'Vous écrivez en tant que {name} sur {site}' ),
			'de' => array( 'backToPortal' => 'Zurück zu WordPress', 'title' => 'Copyroom', 'writingAs' => 'Du schreibst als {name} auf {site}' ),
			'ar' => array( 'backToPortal' => 'العودة إلى ووردبريس', 'title' => 'Copyroom', 'writingAs' => 'تكتب باسم {name} على {site}' ),
		);
		foreach ( array( 'en' => &$en, $code => &$main ) as $c => &$tree ) {
			if ( isset( $own[ $c ] ) ) {
				$tree['editor'] = array_merge( isset( $tree['editor'] ) ? $tree['editor'] : array(), $own[ $c ] );
			}
		}
		unset( $tree );
		return array( $main, $en );
	}

	public static function assets( $hook ) {
		if ( 'toplevel_page_' . self::PAGE !== $hook ) {
			return;
		}
		$ed   = self::edition();
		$v    = COPYROOM_VERSION . '-' . ( is_readable( $ed['dir'] . 'assets/build.json' ) ? substr( md5_file( $ed['dir'] . 'assets/build.json' ), 0, 8 ) : '0' );
		$code = self::locale_code();
		list( $strings, $fallback ) = self::strings( $code );
		$s = Copyroom_Settings::get();
		if ( current_user_can( 'upload_files' ) ) {
			wp_enqueue_media();
		}
		wp_enqueue_style( 'copyroom-editor', $ed['url'] . 'assets/copyroom-editor.css', array(), $v );
		wp_enqueue_script( 'copyroom-editor', $ed['url'] . 'assets/copyroom-editor.js', array_merge( array( 'react', 'react-dom', 'react-jsx-runtime' ), current_user_can( 'upload_files' ) ? array( 'media-editor' ) : array() ), $v, array( 'in_footer' => true ) );
		wp_enqueue_script( 'copyroom-idle', COPYROOM_URL . 'assets/js/copyroom-idle.js', array(), $v, array( 'in_footer' => true ) );
		$config = array(
			'restBase'   => untrailingslashit( rest_url( 'copyroom/v1/editor' ) ),
			'nonce'      => wp_create_nonce( 'wp_rest' ),
			'nonceUrl'   => admin_url( 'admin-ajax.php?action=rest-nonce' ),
			'locale'     => $code,
			'i18n'       => $strings,
			'i18nFallback' => $fallback,
			'brand'      => self::brand(),
			'siteName'   => get_bloginfo( 'name' ),
			'siteUrl'    => home_url( '/' ),
			'adminUrl'   => admin_url(),
			// True when this user is kept out of wp-admin (Copyroom Pro's lock): the "WordPress admin" link would only bounce back.
			'adminLocked' => (bool) apply_filters( 'copyroom_admin_locked', false, get_current_user_id() ),
			'backHref'   => admin_url( 'edit.php' ),
			'manageBase' => untrailingslashit( rest_url( 'copyroom/v1/manage' ) ),
			'canAdmin'   => current_user_can( 'manage_options' ),
			'userName'   => wp_get_current_user()->display_name,
			'profile'    => Copyroom_Manage::profile_data(),
			'view'       => ( isset( $_GET['view'] ) && in_array( sanitize_key( wp_unslash( $_GET['view'] ) ), array( 'settings', 'profile', 'reports', 'hub' ), true ) ) ? sanitize_key( wp_unslash( $_GET['view'] ) ) : 'content', // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- navigation only.
			'logoutUrl'  => self::logout_url( apply_filters( 'copyroom_logout_redirect', wp_login_url() ) ),
			'features'   => Copyroom_Features::all(),
			'version'    => COPYROOM_VERSION,
			'isPro'      => Copyroom_Features::is_pro(),
			'open'       => array(
				'post' => isset( $_GET['post'] ) ? (int) $_GET['post'] : 0, // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- navigation only.
				'type' => isset( $_GET['type'] ) ? sanitize_key( wp_unslash( $_GET['type'] ) ) : 'post', // phpcs:ignore WordPress.Security.NonceVerification.Recommended
				'new'  => isset( $_GET['new'] ), // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			),
			'idle'       => array( 'minutes' => (int) $s['idle_minutes'], 'logoutUrl' => self::logout_url( add_query_arg( 'copyroom_idle', '1', wp_login_url() ) ), 'warnSeconds' => 60, 'pingUrl' => admin_url( 'admin-ajax.php' ), 'nonce' => wp_create_nonce( 'copyroom_idle' ) ),
			'strings'    => array(
				'idleTitle' => __( 'Are you still there?', 'copyroom' ),
				/* translators: %s: seconds */
				'idleBody'  => __( 'For your safety you will be signed out in %s seconds.', 'copyroom' ),
				'idleStay'  => __( 'Stay signed in', 'copyroom' ),
				'idleSaveNow' => __( 'Unsaved changes are lost when you are signed out. Save now (Ctrl+S).', 'copyroom' ),
				'idleSaved' => __( 'Your draft is being saved.', 'copyroom' ),
				/* translators: %d: minutes */
				'idleNote'  => __( 'You are signed out after %d minutes without activity, and unsaved work is lost. Save often (Ctrl+S).', 'copyroom' ),
				'idleNoteOk' => __( 'Got it', 'copyroom' ),
			),
		);
		$config = apply_filters( 'copyroom_editor_config', $config );
		wp_add_inline_script( 'copyroom-editor', 'window.CopyroomEditor = ' . wp_json_encode( $config ) . ';', 'before' );
		wp_add_inline_script( 'copyroom-idle', '', 'before' );
		// The editor takes the whole window, like a document: no admin menu, bar or footer around it.
		wp_add_inline_style( 'copyroom-editor', 'html.wp-toolbar{padding-top:0!important}#wpadminbar,#adminmenumain,#wpfooter,.notice,.update-nag,#screen-meta,#screen-meta-links{display:none!important}#wpcontent,#wpbody-content{margin:0!important;padding:0!important;float:none}#wpbody{margin-top:0}#copyroom-root{min-height:100vh;background:#fff}' );
	}

	public static function render() {
		if ( ! Copyroom_Access::may_write( get_current_user_id() ) ) {
			wp_die( esc_html__( 'Copyroom is not switched on for your account.', 'copyroom' ), '', array( 'response' => 403 ) );
		}
		// Copyroom Pro can take over the screen (its two-step check and setup pages).
		if ( apply_filters( 'copyroom_render_override', false ) ) {
			return;
		}
		echo '<div id="copyroom-root"><noscript>' . esc_html__( 'Copyroom needs JavaScript.', 'copyroom' ) . '</noscript></div>';
	}
}
