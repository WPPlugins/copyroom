<?php
/**
 * A plain way to learn about Copyroom Pro from inside the free plugin, within the WordPress.org guidelines:
 * a link in the plugin's row on the Plugins screen, one information page under the Copyroom menu, and one notice that can be
 * dismissed (remembered for each person) and appears only on Copyroom's own settings page. Nothing in the free plugin is locked,
 * disabled or switched off to push an upgrade, and this file holds no Pro code: it only describes Pro and links to our site.
 * All of it disappears while the Copyroom Pro plugin is active.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Upgrade {

	/** The information page under the Copyroom menu. */
	const PAGE = 'copyroom-upgrade';

	/** User meta: when this person dismissed the notice. */
	const META = 'copyroom_upsell_dismissed';

	/** Where the plans and prices are shown. */
	const PRICING_URL = 'https://copyroom.ink/price/';

	public static function init() {
		if ( self::pro_active() ) {
			return;
		}
		add_action( 'admin_menu', array( __CLASS__, 'menu' ), 30 ); // After Settings (priority 20).
		add_filter( 'plugin_action_links_' . plugin_basename( COPYROOM_FILE ), array( __CLASS__, 'action_links' ), 20 );
		add_action( 'admin_notices', array( __CLASS__, 'notice' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
		add_action( 'wp_ajax_copyroom_dismiss_upsell', array( __CLASS__, 'dismiss' ) );
	}

	/** True while the Copyroom Pro plugin is active (it says so through this filter). Then nothing here is shown. */
	public static function pro_active() {
		return (bool) apply_filters( 'copyroom_pro_plugin_active', false );
	}

	public static function url() {
		return admin_url( 'admin.php?page=' . self::PAGE );
	}

	public static function menu() {
		add_submenu_page( Copyroom_Admin::PAGE, __( 'Copyroom Pro', 'copyroom' ), __( 'Copyroom Pro', 'copyroom' ), 'manage_options', self::PAGE, array( __CLASS__, 'render' ) );
	}

	/** One link, after Settings and Deactivate in the plugin's row. It opens the information page, not a shop. */
	public static function action_links( $links ) {
		if ( current_user_can( 'manage_options' ) ) {
			$links[] = '<a href="' . esc_url( self::url() ) . '">' . esc_html__( 'Upgrade to Pro', 'copyroom' ) . '</a>';
		}
		return $links;
	}

	/** True when this is Copyroom's own settings page. */
	private static function on_settings_page() {
		global $plugin_page;
		return isset( $plugin_page ) && Copyroom_Settings::PAGE === $plugin_page;
	}

	private static function notice_wanted() {
		return ! self::pro_active() && current_user_can( 'manage_options' ) && self::on_settings_page() && ! get_user_meta( get_current_user_id(), self::META, true );
	}

	public static function notice() {
		if ( ! self::notice_wanted() ) {
			return;
		}
		?>
		<div class="notice notice-info is-dismissible copyroom-upsell" data-url="<?php echo esc_url( admin_url( 'admin-ajax.php' ) ); ?>" data-nonce="<?php echo esc_attr( wp_create_nonce( 'copyroom_dismiss_upsell' ) ); ?>">
			<p>
				<?php esc_html_e( 'Copyroom is free and complete as it is. For teams and agencies, the separate Copyroom Pro plugin adds scheduling, revisions, search-engine fields, writing help with your own AI key and more.', 'copyroom' ); ?>
				<a href="<?php echo esc_url( self::url() ); ?>"><?php esc_html_e( 'See what Pro adds', 'copyroom' ); ?></a>
			</p>
		</div>
		<?php
	}

	/** The small script that remembers the dismissal. Only loaded where the notice shows. */
	public static function assets() {
		if ( ! self::notice_wanted() ) {
			return;
		}
		wp_enqueue_script( 'copyroom-notice', COPYROOM_URL . 'assets/js/copyroom-notice.js', array(), COPYROOM_VERSION, array( 'in_footer' => true ) );
	}

	/** Remembers, for this person only, that the notice was dismissed. */
	public static function dismiss() {
		check_ajax_referer( 'copyroom_dismiss_upsell', 'nonce' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( null, 403 );
		}
		update_user_meta( get_current_user_id(), self::META, time() );
		wp_send_json_success();
	}

	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$items = array(
			__( 'Schedule a post to publish on the date and time you choose', 'copyroom' ),
			__( 'Go back to earlier versions of a post', 'copyroom' ),
			__( 'Search-engine title and description fields, with checks while you write', 'copyroom' ),
			__( 'Writing help with your own AI key: proofread, rewrite, shorten or change the tone. You approve every suggestion', 'copyroom' ),
			__( 'Tables your readers can search, sort and filter', 'copyroom' ),
			__( 'Design tools: fonts, table styles, charts and equations', 'copyroom' ),
			__( 'Choose writers by role or one by one, and save drafts automatically', 'copyroom' ),
			__( 'A sign-in page with your own logo and colours, and two-step sign-in for writers', 'copyroom' ),
			__( 'For agencies: manage many client sites from one place and send clients a monthly content report', 'copyroom' ),
		);
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Copyroom Pro', 'copyroom' ); ?></h1>
			<p><?php esc_html_e( 'Copyroom is free, and everything in it works fully. You do not need Pro to keep using it. Copyroom Pro is a separate paid plugin for teams and agencies who want more.', 'copyroom' ); ?></p>
			<h2><?php esc_html_e( 'What Copyroom Pro adds', 'copyroom' ); ?></h2>
			<ul class="ul-disc">
				<?php foreach ( $items as $item ) : ?>
					<li><?php echo esc_html( $item ); ?></li>
				<?php endforeach; ?>
			</ul>
			<p><?php esc_html_e( 'Pro is a yearly licence for each site. After you buy, your licence key arrives in your purchase email. Install Copyroom Pro next to this plugin, then enter the key under Copyroom > Copyroom Pro.', 'copyroom' ); ?></p>
			<p>
				<a class="button button-primary" href="<?php echo esc_url( self::PRICING_URL ); ?>" target="_blank" rel="noopener noreferrer"><?php esc_html_e( 'See plans and prices', 'copyroom' ); ?><span class="screen-reader-text"> <?php esc_html_e( '(opens in a new tab)', 'copyroom' ); ?></span></a>
			</p>
		</div>
		<?php
	}
}
