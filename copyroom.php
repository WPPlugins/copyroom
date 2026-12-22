<?php
/**
 * Plugin Name:       Copyroom – Distraction-Free Blog Writing Editor
 * Plugin URI:        https://copyroom.ink/
 * Description:       A quiet, document-style editor for posts, pages and custom post types. Writers write and publish without the WordPress admin screens.
 * Version:           0.1.3
 * Requires at least: 6.6
 * Requires PHP:      7.4
 * Author:            WP Warden
 * Author URI:        https://wpwarden.io/
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       copyroom
 * Domain Path:       /languages
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'COPYROOM_VERSION', '0.1.3' );
define( 'COPYROOM_FILE', __FILE__ );
define( 'COPYROOM_DIR', plugin_dir_path( __FILE__ ) );
define( 'COPYROOM_URL', plugin_dir_url( __FILE__ ) );

require_once COPYROOM_DIR . 'includes/class-copyroom-features.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-settings.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-access.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-admin.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-upgrade.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-feedback.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-manage.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-frontend.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-table-width.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-task-list.php';
require_once COPYROOM_DIR . 'includes/class-copyroom-block-basics.php';
// The editor server code (forked from the WP Warden care-plan editor on 2026-11-29, now owned here).
require_once COPYROOM_DIR . 'includes/editor/class-copyroom-editor-api.php';
require_once COPYROOM_DIR . 'includes/editor/class-copyroom-elementor-text.php';
/** Starts Copyroom once all plugins are loaded, so Copyroom Pro (if installed) can hook in first. */
function copyroom_boot() {
	// Copyroom Pro (while its licence is active) supplies the complete editor interface to the browser and the complete server side of it,
	// and says so here. The free editor then stays out of the way instead of registering the same routes twice.
	if ( ! apply_filters( 'copyroom_editor_api_replaced', false ) ) {
		( new Copyroom_Editor_API() )->init();
	}
	( new Copyroom_Elementor_Text() )->init();
	Copyroom_Settings::init();
	Copyroom_Admin::init();
	Copyroom_Upgrade::init();
	Copyroom_Feedback::init();
	Copyroom_Manage::init();
	Copyroom_Frontend::init();
	Copyroom_Table_Width::init();
	Copyroom_Task_List::init();
	Copyroom_Block_Basics::init();
}
add_action( 'plugins_loaded', 'copyroom_boot', 20 );

/** French, German and Arabic text for what writers and visitors see ships in /languages; WordPress.org translations, when present, take over. */
add_action( 'init', function () {
	load_plugin_textdomain( 'copyroom', false, dirname( plugin_basename( COPYROOM_FILE ) ) . '/languages' ); // phpcs:ignore PluginCheck.CodeAnalysis.DiscouragedFunctions.load_plugin_textdomainFound -- ships its own translations as a fallback.
} );

register_activation_hook( __FILE__, function () {
	Copyroom_Settings::ensure_defaults();
	Copyroom_Feedback::remember_first_seen();
} );
