<?php
/**
 * Plugin Name:       AutoBlog Sync
 * Plugin URI:        https://autoblog.app/docs/wordpress
 * Description:       Imports the posts AutoBlog writes for your site into WordPress, keeps them updated through webhooks and an hourly sync, and adds an [autoblog_posts] shortcode for a latest-posts widget.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            AutoBlog
 * Author URI:        https://autoblog.app
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       autoblog-sync
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

define( 'AUTOBLOG_SYNC_VERSION', '1.0.0' );
define( 'AUTOBLOG_SYNC_FILE', __FILE__ );
define( 'AUTOBLOG_SYNC_DIR', plugin_dir_path( __FILE__ ) );

require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-settings.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-api-client.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-importer.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-sync.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-webhook.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-canonical.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-shortcode.php';
require_once AUTOBLOG_SYNC_DIR . 'includes/class-autoblog-admin.php';

/**
 * Activation: schedule the hourly sync.
 */
function autoblog_sync_activate() {
	AutoBlog_Sync::schedule();
}
register_activation_hook( __FILE__, 'autoblog_sync_activate' );

/**
 * Deactivation: stop the hourly sync. Options are kept until uninstall.
 */
function autoblog_sync_deactivate() {
	AutoBlog_Sync::unschedule();
}
register_deactivation_hook( __FILE__, 'autoblog_sync_deactivate' );

/**
 * Wire up every component once plugins are loaded.
 */
function autoblog_sync_bootstrap() {
	AutoBlog_Sync::init();
	AutoBlog_Webhook::init();
	AutoBlog_Canonical::init();
	AutoBlog_Shortcode::init();

	if ( is_admin() ) {
		AutoBlog_Admin::init();
	}
}
add_action( 'plugins_loaded', 'autoblog_sync_bootstrap' );
