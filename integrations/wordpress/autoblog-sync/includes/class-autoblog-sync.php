<?php
/**
 * Full sync: hourly WP-Cron event plus the "Sync now" button.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Pages through GET /posts and imports new or changed posts.
 */
class AutoBlog_Sync {

	const CRON_HOOK = 'autoblog_sync_cron';
	const LOCK      = 'autoblog_sync_lock';
	const PAGE_SIZE = 50;
	const MAX_PAGES = 200; // Safety cap: 10,000 posts.

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( self::CRON_HOOK, array( __CLASS__, 'run_cron' ) );

		// Self-heal the schedule (e.g. after a migration wiped cron).
		add_action(
			'init',
			function () {
				if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
					self::schedule();
				}
			}
		);
	}

	/**
	 * Schedule the hourly event.
	 */
	public static function schedule() {
		if ( ! wp_next_scheduled( self::CRON_HOOK ) ) {
			wp_schedule_event( time() + MINUTE_IN_SECONDS, 'hourly', self::CRON_HOOK );
		}
	}

	/**
	 * Remove the hourly event.
	 */
	public static function unschedule() {
		wp_clear_scheduled_hook( self::CRON_HOOK );
	}

	/**
	 * Cron callback.
	 */
	public static function run_cron() {
		if ( AutoBlog_Settings::has_api_key() ) {
			self::run( 'cron' );
		}
	}

	/**
	 * Run a full sync.
	 *
	 * @param string $trigger cron|manual.
	 * @return array|WP_Error Counts on success.
	 */
	public static function run( $trigger = 'manual' ) {
		if ( get_transient( self::LOCK ) ) {
			return new WP_Error( 'autoblog_locked', __( 'A sync is already running. Try again in a few minutes.', 'autoblog-sync' ) );
		}
		set_transient( self::LOCK, 1, 10 * MINUTE_IN_SECONDS );

		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 300 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
		}

		$client = AutoBlog_Api_Client::from_settings();
		$counts = array(
			'created' => 0,
			'updated' => 0,
			'skipped' => 0,
			'failed'  => 0,
		);
		$error  = null;
		$page   = 1;

		do {
			$list = $client->list_posts( $page, self::PAGE_SIZE );
			if ( is_wp_error( $list ) ) {
				$error = $list;
				break;
			}

			$items = ( isset( $list['data'] ) && is_array( $list['data'] ) ) ? $list['data'] : array();

			foreach ( $items as $summary ) {
				if ( ! is_array( $summary ) || empty( $summary['slug'] ) ) {
					continue;
				}
				if ( ! AutoBlog_Importer::needs_update( $summary ) ) {
					++$counts['skipped'];
					continue;
				}

				$post = $client->get_post( $summary['slug'] );
				if ( is_wp_error( $post ) ) {
					$status = self::error_status( $post );
					if ( 401 === $status || 429 === $status ) {
						$error = $post; // Stop: every following request would fail too.
						break 2;
					}
					++$counts['failed'];
					$error = $post;
					continue;
				}

				$result = AutoBlog_Importer::upsert( $post );
				if ( is_wp_error( $result ) ) {
					++$counts['failed'];
					$error = $result;
					continue;
				}
				++$counts[ 'skipped' === $result['action'] ? 'skipped' : $result['action'] ];
			}

			$has_more = ! empty( $list['hasMore'] );
			++$page;
		} while ( $has_more && $page <= self::MAX_PAGES );

		delete_transient( self::LOCK );

		$now      = time();
		$previous = AutoBlog_Settings::status();
		AutoBlog_Settings::update_status(
			array(
				'last_run'     => $now,
				'last_trigger' => $trigger,
				'last_counts'  => $counts,
				'last_error'   => $error ? $error->get_error_message() : '',
				'last_success' => $error ? ( isset( $previous['last_success'] ) ? (int) $previous['last_success'] : 0 ) : $now,
			)
		);

		// Nothing imported + error: return the error. Partial sync: return counts (the error stays in the status).
		return $error && 0 === $counts['created'] + $counts['updated'] ? $error : $counts;
	}

	/**
	 * HTTP status stored on an API error.
	 *
	 * @param WP_Error $error Error.
	 * @return int
	 */
	private static function error_status( WP_Error $error ) {
		$data = $error->get_error_data();
		return ( is_array( $data ) && isset( $data['status'] ) ) ? (int) $data['status'] : 0;
	}
}
