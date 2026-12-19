<?php
/**
 * Uninstall: remove options, transients and the cron event.
 *
 * Imported posts are kept: they are regular WordPress posts now.
 *
 * @package AutoBlogSync
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

delete_option( 'autoblog_sync_settings' );
delete_option( 'autoblog_sync_status' );
delete_transient( 'autoblog_sync_lock' );
wp_clear_scheduled_hook( 'autoblog_sync_cron' );
