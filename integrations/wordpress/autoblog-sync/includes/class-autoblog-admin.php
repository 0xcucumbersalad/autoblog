<?php
/**
 * Settings → AutoBlog admin page.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Renders the settings form, the sync status and the "Sync now" action.
 */
class AutoBlog_Admin {

	const PAGE        = 'autoblog-sync';
	const SYNC_ACTION = 'autoblog_sync_now';

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', array( 'AutoBlog_Settings', 'register' ) );
		add_action( 'admin_post_' . self::SYNC_ACTION, array( __CLASS__, 'handle_sync_now' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( AUTOBLOG_SYNC_FILE ), array( __CLASS__, 'action_links' ) );
	}

	/**
	 * Add the page under Settings.
	 */
	public static function menu() {
		add_options_page(
			__( 'AutoBlog', 'autoblog-sync' ),
			__( 'AutoBlog', 'autoblog-sync' ),
			'manage_options',
			self::PAGE,
			array( __CLASS__, 'render' )
		);
	}

	/**
	 * "Settings" link on the Plugins screen.
	 *
	 * @param array $links Links.
	 * @return array
	 */
	public static function action_links( $links ) {
		array_unshift(
			$links,
			'<a href="' . esc_url( admin_url( 'options-general.php?page=' . self::PAGE ) ) . '">' . esc_html__( 'Settings', 'autoblog-sync' ) . '</a>'
		);
		return $links;
	}

	/**
	 * "Sync now" handler (admin-post.php).
	 */
	public static function handle_sync_now() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'autoblog-sync' ), 403 );
		}
		check_admin_referer( self::SYNC_ACTION );

		$result = AutoBlog_Sync::run( 'manual' );

		wp_safe_redirect(
			add_query_arg(
				array(
					'page'          => self::PAGE,
					'autoblog_sync' => is_wp_error( $result ) ? 'error' : 'done',
				),
				admin_url( 'options-general.php' )
			)
		);
		exit;
	}

	/**
	 * Render the page.
	 */
	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		$settings = AutoBlog_Settings::all();
		$status   = AutoBlog_Settings::status();
		$name     = AutoBlog_Settings::OPTION;

		// Read-only display flag set by our own redirect; no state change happens here.
		$sync_flag = isset( $_GET['autoblog_sync'] ) ? sanitize_key( wp_unslash( $_GET['autoblog_sync'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'AutoBlog', 'autoblog-sync' ); ?></h1>

			<?php settings_errors( $name ); ?>

			<?php if ( 'done' === $sync_flag ) : ?>
				<div class="notice notice-success is-dismissible"><p><?php esc_html_e( 'Sync finished.', 'autoblog-sync' ); ?></p></div>
			<?php elseif ( 'error' === $sync_flag ) : ?>
				<div class="notice notice-error is-dismissible"><p><?php esc_html_e( 'Sync failed. See the last error below.', 'autoblog-sync' ); ?></p></div>
			<?php endif; ?>

			<form method="post" action="options.php">
				<?php settings_fields( 'autoblog_sync' ); ?>

				<h2><?php esc_html_e( 'Connection', 'autoblog-sync' ); ?></h2>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="autoblog-api-base"><?php esc_html_e( 'API base URL', 'autoblog-sync' ); ?></label></th>
						<td>
							<input type="url" class="regular-text" id="autoblog-api-base" name="<?php echo esc_attr( $name ); ?>[api_base]" value="<?php echo esc_attr( $settings['api_base'] ); ?>" />
							<p class="description"><?php esc_html_e( 'Leave the default unless AutoBlog support told you otherwise.', 'autoblog-sync' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="autoblog-api-key"><?php esc_html_e( 'API key', 'autoblog-sync' ); ?></label></th>
						<td>
							<input type="password" class="regular-text" id="autoblog-api-key" name="<?php echo esc_attr( $name ); ?>[api_key]" value="" autocomplete="off" placeholder="<?php echo esc_attr( $settings['api_key'] ? AutoBlog_Settings::mask( $settings['api_key'], 'ab_pk_' ) : 'ab_pk_…' ); ?>" />
							<?php if ( $settings['api_key'] ) : ?>
								<p class="description">
									<?php
									/* translators: %s: masked key */
									printf( esc_html__( 'Saved: %s. Leave blank to keep it.', 'autoblog-sync' ), esc_html( AutoBlog_Settings::mask( $settings['api_key'], 'ab_pk_' ) ) );
									?>
								</p>
								<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[api_key_remove]" value="1" /> <?php esc_html_e( 'Remove saved key', 'autoblog-sync' ); ?></label>
							<?php else : ?>
								<p class="description"><?php esc_html_e( 'Create one in your AutoBlog dashboard: Site → Integrations.', 'autoblog-sync' ); ?></p>
							<?php endif; ?>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="autoblog-webhook-secret"><?php esc_html_e( 'Webhook signing secret', 'autoblog-sync' ); ?></label></th>
						<td>
							<input type="password" class="regular-text" id="autoblog-webhook-secret" name="<?php echo esc_attr( $name ); ?>[webhook_secret]" value="" autocomplete="off" placeholder="<?php echo esc_attr( $settings['webhook_secret'] ? AutoBlog_Settings::mask( $settings['webhook_secret'], 'whsec_' ) : 'whsec_…' ); ?>" />
							<?php if ( $settings['webhook_secret'] ) : ?>
								<p class="description"><?php esc_html_e( 'Saved. Leave blank to keep it.', 'autoblog-sync' ); ?></p>
								<label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[webhook_secret_remove]" value="1" /> <?php esc_html_e( 'Remove saved secret', 'autoblog-sync' ); ?></label>
							<?php endif; ?>
							<p class="description">
								<?php esc_html_e( 'Optional, for instant updates. In AutoBlog → Integrations add a webhook with this URL, then paste the secret shown there:', 'autoblog-sync' ); ?>
								<br /><code><?php echo esc_html( AutoBlog_Webhook::url() ); ?></code>
							</p>
						</td>
					</tr>
				</table>

				<h2><?php esc_html_e( 'Import', 'autoblog-sync' ); ?></h2>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="autoblog-post-status"><?php esc_html_e( 'Import new posts as', 'autoblog-sync' ); ?></label></th>
						<td>
							<select id="autoblog-post-status" name="<?php echo esc_attr( $name ); ?>[post_status]">
								<option value="draft" <?php selected( $settings['post_status'], 'draft' ); ?>><?php esc_html_e( 'Draft', 'autoblog-sync' ); ?></option>
								<option value="publish" <?php selected( $settings['post_status'], 'publish' ); ?>><?php esc_html_e( 'Published', 'autoblog-sync' ); ?></option>
							</select>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="autoblog-category"><?php esc_html_e( 'Category', 'autoblog-sync' ); ?></label></th>
						<td>
							<?php
							wp_dropdown_categories(
								array(
									'id'               => 'autoblog-category',
									'name'             => $name . '[category]',
									'selected'         => (int) $settings['category'],
									'hide_empty'       => false,
									'show_option_none' => __( 'Default category', 'autoblog-sync' ),
									'option_none_value' => 0,
								)
							);
							?>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="autoblog-author"><?php esc_html_e( 'Author', 'autoblog-sync' ); ?></label></th>
						<td>
							<?php
							wp_dropdown_users(
								array(
									'id'                => 'autoblog-author',
									'name'              => $name . '[author]',
									'selected'          => (int) $settings['author'],
									'capability'        => array( 'edit_posts' ),
									'show_option_none'  => __( 'Not set', 'autoblog-sync' ),
									'option_none_value' => 0,
								)
							);
							?>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Canonical URL', 'autoblog-sync' ); ?></th>
						<td>
							<fieldset>
								<label><input type="radio" name="<?php echo esc_attr( $name ); ?>[canonical_mode]" value="autoblog" <?php checked( $settings['canonical_mode'], 'autoblog' ); ?> /> <?php esc_html_e( 'Point to the AutoBlog post (recommended when both copies are public)', 'autoblog-sync' ); ?></label><br />
								<label><input type="radio" name="<?php echo esc_attr( $name ); ?>[canonical_mode]" value="wordpress" <?php checked( $settings['canonical_mode'], 'wordpress' ); ?> /> <?php esc_html_e( 'Keep the WordPress URL (no override)', 'autoblog-sync' ); ?></label>
							</fieldset>
						</td>
					</tr>
				</table>

				<?php submit_button(); ?>
			</form>

			<hr />

			<h2><?php esc_html_e( 'Sync', 'autoblog-sync' ); ?></h2>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><?php esc_html_e( 'Last sync', 'autoblog-sync' ); ?></th>
					<td>
						<?php
						if ( ! empty( $status['last_run'] ) ) {
							$counts = isset( $status['last_counts'] ) && is_array( $status['last_counts'] ) ? $status['last_counts'] : array();
							echo esc_html(
								sprintf(
									/* translators: 1: date, 2: created, 3: updated, 4: unchanged, 5: failed */
									__( '%1$s — %2$d created, %3$d updated, %4$d unchanged, %5$d failed', 'autoblog-sync' ),
									wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), (int) $status['last_run'] ),
									isset( $counts['created'] ) ? (int) $counts['created'] : 0,
									isset( $counts['updated'] ) ? (int) $counts['updated'] : 0,
									isset( $counts['skipped'] ) ? (int) $counts['skipped'] : 0,
									isset( $counts['failed'] ) ? (int) $counts['failed'] : 0
								)
							);
						} else {
							esc_html_e( 'Never', 'autoblog-sync' );
						}
						?>
					</td>
				</tr>
				<?php if ( ! empty( $status['last_error'] ) ) : ?>
					<tr>
						<th scope="row"><?php esc_html_e( 'Last error', 'autoblog-sync' ); ?></th>
						<td><span style="color:#b32d2e;"><?php echo esc_html( $status['last_error'] ); ?></span></td>
					</tr>
				<?php endif; ?>
				<?php if ( ! empty( $status['last_webhook'] ) ) : ?>
					<tr>
						<th scope="row"><?php esc_html_e( 'Last webhook', 'autoblog-sync' ); ?></th>
						<td><?php echo esc_html( wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), (int) $status['last_webhook'] ) ); ?></td>
					</tr>
				<?php endif; ?>
				<?php if ( ! empty( $status['last_webhook_error'] ) ) : ?>
					<tr>
						<th scope="row"><?php esc_html_e( 'Last webhook error', 'autoblog-sync' ); ?></th>
						<td><span style="color:#b32d2e;"><?php echo esc_html( $status['last_webhook_error'] ); ?></span></td>
					</tr>
				<?php endif; ?>
				<tr>
					<th scope="row"><?php esc_html_e( 'Next automatic sync', 'autoblog-sync' ); ?></th>
					<td>
						<?php
						$next = wp_next_scheduled( AutoBlog_Sync::CRON_HOOK );
						echo esc_html( $next ? wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), $next ) : __( 'Not scheduled', 'autoblog-sync' ) );
						?>
					</td>
				</tr>
			</table>

			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="<?php echo esc_attr( self::SYNC_ACTION ); ?>" />
				<?php wp_nonce_field( self::SYNC_ACTION ); ?>
				<?php submit_button( __( 'Sync now', 'autoblog-sync' ), 'secondary', 'submit', false, $settings['api_key'] ? array() : array( 'disabled' => 'disabled' ) ); ?>
			</form>

			<h2><?php esc_html_e( 'Latest-posts widget', 'autoblog-sync' ); ?></h2>
			<p><?php esc_html_e( 'Add this shortcode to any page or widget:', 'autoblog-sync' ); ?> <code>[autoblog_posts limit="6" layout="list"]</code></p>
		</div>
		<?php
	}
}
