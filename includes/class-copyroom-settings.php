<?php
/**
 * Copyroom settings: who writes in Copyroom, the idle time-out, which content types, and the redirect.
 * Stored in one option, `copyroom_settings`. Copyroom Pro extends the "who" part (roles, single users or a mix).
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Settings {

	const OPTION = 'copyroom_settings';

	/** Page slug under the Copyroom top-level menu (it used to be a page under Settings). */
	const PAGE = 'copyroom-settings';

	public static function defaults() {
		return array(
			'roles'          => array( 'author' ), // User roles that may write in Copyroom (administrators can always use Copyroom).
			'idle_minutes'   => 30,                // Sign out after this many minutes without activity. 0 = never.
			'post_types'     => array(),            // Extra types the editor may open (post and page always). Empty = every editable type.
			'redirect'       => 1,                 // Send assigned users to Copyroom when they open the standard editor.
			'admin_redirect' => 0,                 // Also redirect administrators.
			'elementor_text' => 1,                 // Open Elementor pages in text mode.
		);
	}

	public static function get() {
		$saved = get_option( self::OPTION, array() );
		$saved = is_array( $saved ) ? $saved : array();
		// Backward-compat: migrate legacy single 'role' string to 'roles' array.
		if ( isset( $saved['role'] ) && ! isset( $saved['roles'] ) ) {
			$saved['roles'] = array( (string) $saved['role'] );
			unset( $saved['role'] );
		}
		return array_merge( self::defaults(), $saved );
	}

	public static function ensure_defaults() {
		if ( false === get_option( self::OPTION, false ) ) {
			add_option( self::OPTION, self::defaults(), '', false );
		}
	}

	public static function allowed_types() {
		$types = self::get()['post_types'];
		return is_array( $types ) ? array_values( array_filter( array_map( 'sanitize_key', $types ) ) ) : array();
	}

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ), 20 ); // After the top-level Copyroom menu (priority 10) exists.
		// WordPress checks access to a page before admin_init runs, so the old address is caught when access is denied.
		add_action( 'admin_page_access_denied', array( __CLASS__, 'redirect_legacy' ) );
		add_action( 'admin_init', array( __CLASS__, 'register' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( COPYROOM_FILE ), array( __CLASS__, 'action_links' ) );
	}

	/** Address of the settings page. */
	public static function url() {
		return admin_url( 'admin.php?page=' . self::PAGE );
	}

	public static function action_links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( self::url() ) . '">' . esc_html__( 'Settings', 'copyroom' ) . '</a>' );
		return $links;
	}

	/** The settings live under the Copyroom menu. Only people who may manage options see the entry. */
	public static function menu() {
		add_submenu_page( Copyroom_Admin::PAGE, __( 'Copyroom', 'copyroom' ), __( 'Settings', 'copyroom' ), 'manage_options', self::PAGE, array( __CLASS__, 'render' ) );
	}

	/**
	 * The page used to be Settings > Copyroom (options-general.php?page=copyroom-settings). Old bookmarks and links keep working:
	 * an administrator who opens the old address is sent to the new one, with any other query values kept.
	 */
	public static function redirect_legacy() {
		global $pagenow;
		if ( 'options-general.php' !== $pagenow || ! isset( $_GET['page'] ) || self::PAGE !== sanitize_key( wp_unslash( $_GET['page'] ) ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a plain navigation, nothing is changed.
			return;
		}
		if ( ! current_user_can( 'manage_options' ) ) {
			return; // WordPress shows its usual "not allowed" message.
		}
		$args = array_filter( (array) wp_unslash( $_GET ), 'is_scalar' ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended,WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- only re-encoded into a redirect to this site's own admin.
		$args['page'] = self::PAGE; // the canonical page slug, so a mixed-case or odd old link still lands on the new menu entry.
		wp_safe_redirect( admin_url( 'admin.php?' . http_build_query( $args ) ) );
		exit;
	}

	public static function register() {
		register_setting( 'copyroom', self::OPTION, array( 'type' => 'array', 'sanitize_callback' => array( __CLASS__, 'sanitize' ), 'default' => self::defaults() ) );
	}

	public static function sanitize( $in ) {
		$in         = is_array( $in ) ? $in : array();
		$all_roles  = array_keys( wp_roles()->roles );
		// Accept roles[] array from the form; fall back to legacy role string if present.
		if ( isset( $in['roles'] ) && is_array( $in['roles'] ) ) {
			$raw_roles = $in['roles'];
		} elseif ( isset( $in['role'] ) ) {
			$raw_roles = array( (string) $in['role'] );
		} else {
			$raw_roles = array( 'author' );
		}
		// Keep only valid, non-administrator roles.
		$clean_roles = array_values( array_filter(
			array_map( 'sanitize_key', $raw_roles ),
			function( $r ) use ( $all_roles ) {
				return in_array( $r, $all_roles, true ) && 'administrator' !== $r;
			}
		) );
		if ( empty( $clean_roles ) ) {
			$clean_roles = array( 'author' );
		}
		$out = array(
			'roles'          => $clean_roles,
			'idle_minutes'   => isset( $in['idle_minutes'] ) ? max( 0, min( 1440, (int) $in['idle_minutes'] ) ) : 30,
			'post_types'     => isset( $in['post_types'] ) && is_array( $in['post_types'] ) ? array_values( array_filter( array_map( 'sanitize_key', $in['post_types'] ) ) ) : array(),
			'redirect'       => ! empty( $in['redirect'] ) ? 1 : 0,
			'admin_redirect' => ! empty( $in['admin_redirect'] ) ? 1 : 0,
			'elementor_text' => ! empty( $in['elementor_text'] ) ? 1 : 0,
		);
		// Copyroom Pro adds its own fields (more roles, single users) through this filter.
		return (array) apply_filters( 'copyroom_sanitize_settings', $out, $in );
	}

	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$s      = self::get();
		$name   = self::OPTION;
		$roles  = wp_roles()->roles;
		$types  = get_post_types( array( 'show_ui' => true ), 'objects' );
		$skip   = array( 'attachment', 'wp_block', 'wp_template', 'wp_template_part', 'wp_navigation', 'wp_global_styles', 'wp_font_family', 'wp_font_face', 'elementor_library', 'e-floating-buttons' );
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Copyroom', 'copyroom' ); ?></h1>
			<?php settings_errors(); ?>
			<p><?php esc_html_e( 'Copyroom is a quiet, document-style editor. Choose who writes in it and how it behaves.', 'copyroom' ); ?>
				<a href="<?php echo esc_url( admin_url( 'admin.php?page=copyroom' ) ); ?>"><?php esc_html_e( 'Open Copyroom', 'copyroom' ); ?></a></p>
			<form method="post" action="options.php">
				<?php settings_fields( 'copyroom' ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><?php esc_html_e( 'Who writes in Copyroom', 'copyroom' ); ?></th>
						<td>
							<?php foreach ( $roles as $slug => $role ) : ?>
								<?php if ( 'administrator' === $slug ) { continue; } ?>
								<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[roles][]" value="<?php echo esc_attr( $slug ); ?>" <?php checked( in_array( $slug, (array) $s['roles'], true ) ); ?>> <?php echo esc_html( translate_user_role( $role['name'] ) ); ?></label><br>
							<?php endforeach; ?>
							<p class="description"><?php esc_html_e( 'Users with any ticked role open Copyroom instead of the standard editor. Administrators can always use Copyroom. What each person may publish is still decided by their WordPress role.', 'copyroom' ); ?></p>
							<?php do_action( 'copyroom_settings_who', $s ); ?>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Redirect', 'copyroom' ); ?></th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[redirect]" value="1" <?php checked( $s['redirect'] ); ?>> <?php esc_html_e( 'Send these users to Copyroom when they add or edit a post or page', 'copyroom' ); ?></label><br>
							<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[admin_redirect]" value="1" <?php checked( $s['admin_redirect'] ); ?>> <?php esc_html_e( 'Also send administrators (not recommended)', 'copyroom' ); ?></label>
							<p class="description"><?php esc_html_e( 'Administrators keep the standard editor by default, with an "Edit in Copyroom" link on each post.', 'copyroom' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="copyroom-idle"><?php esc_html_e( 'Idle time-out (minutes)', 'copyroom' ); ?></label></th>
						<td>
							<input id="copyroom-idle" type="number" min="0" max="1440" class="small-text" name="<?php echo esc_attr( $name ); ?>[idle_minutes]" value="<?php echo esc_attr( (int) $s['idle_minutes'] ); ?>">
							<p class="description"><?php esc_html_e( 'Sign the writer out after this many minutes without activity. A warning comes first. 0 turns it off.', 'copyroom' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Content types', 'copyroom' ); ?></th>
						<td>
							<?php foreach ( $types as $slug => $obj ) : ?>
								<?php if ( in_array( $slug, $skip, true ) || in_array( $slug, array( 'post', 'page' ), true ) || ! post_type_supports( $slug, 'editor' ) ) { continue; } ?>
								<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[post_types][]" value="<?php echo esc_attr( $slug ); ?>" <?php checked( empty( $s['post_types'] ) || in_array( $slug, $s['post_types'], true ) ); ?>> <?php echo esc_html( $obj->labels->name ); ?></label><br>
							<?php endforeach; ?>
							<p class="description"><?php esc_html_e( 'Posts and pages are always available. Tick the other content types Copyroom may open.', 'copyroom' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Elementor pages', 'copyroom' ); ?></th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[elementor_text]" value="1" <?php checked( $s['elementor_text'] ); ?>> <?php esc_html_e( 'Open pages made with Elementor in text mode (change the words, the layout stays)', 'copyroom' ); ?></label>
						</td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>
			<?php do_action( 'copyroom_settings_after_form' ); ?>
		</div>
		<?php
	}
}
