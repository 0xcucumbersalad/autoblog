<?php
/**
 * Settings storage, defaults and sanitization.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Reads and validates the plugin options.
 *
 * All settings live in one option array (autoblog_sync_settings). The
 * last sync result lives in a second, non-autoloaded option
 * (autoblog_sync_status) so it can be written often without touching
 * the settings.
 */
class AutoBlog_Settings {

	const OPTION        = 'autoblog_sync_settings';
	const STATUS_OPTION = 'autoblog_sync_status';
	const DEFAULT_API   = 'https://autoblog.app/api/v1';

	/**
	 * Default values for every setting.
	 *
	 * @return array
	 */
	public static function defaults() {
		return array(
			'api_base'       => self::DEFAULT_API,
			'api_key'        => '',
			'webhook_secret' => '',
			'post_status'    => 'draft',
			'category'       => 0,
			'author'         => 0,
			'canonical_mode' => 'autoblog',
		);
	}

	/**
	 * All settings merged over the defaults.
	 *
	 * @return array
	 */
	public static function all() {
		$saved = get_option( self::OPTION, array() );
		if ( ! is_array( $saved ) ) {
			$saved = array();
		}
		return array_merge( self::defaults(), $saved );
	}

	/**
	 * One setting.
	 *
	 * @param string $key Setting name.
	 * @return mixed
	 */
	public static function get( $key ) {
		$all = self::all();
		return isset( $all[ $key ] ) ? $all[ $key ] : null;
	}

	/**
	 * Whether an API key has been saved.
	 *
	 * @return bool
	 */
	public static function has_api_key() {
		return '' !== (string) self::get( 'api_key' );
	}

	/**
	 * Masks a secret for display: keeps the prefix and the last 4 characters.
	 *
	 * @param string $value  Secret value.
	 * @param string $prefix Known prefix (ab_pk_ / whsec_).
	 * @return string
	 */
	public static function mask( $value, $prefix ) {
		$value = (string) $value;
		if ( '' === $value ) {
			return '';
		}
		return $prefix . str_repeat( '•', 8 ) . substr( $value, -4 );
	}

	/**
	 * Register the option so options.php can save it through our sanitizer.
	 */
	public static function register() {
		register_setting(
			'autoblog_sync',
			self::OPTION,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( __CLASS__, 'sanitize' ),
				'default'           => self::defaults(),
				'show_in_rest'      => false,
			)
		);
	}

	/**
	 * Sanitize the submitted settings.
	 *
	 * Secrets are write-only: an empty field keeps the stored value, and a
	 * "remove" checkbox clears it.
	 *
	 * @param mixed $input Raw input.
	 * @return array
	 */
	public static function sanitize( $input ) {
		$current = self::all();
		$input   = is_array( $input ) ? $input : array();
		$clean   = $current;

		// API base URL: https only (http allowed for localhost while testing).
		if ( isset( $input['api_base'] ) ) {
			$base = untrailingslashit( esc_url_raw( trim( (string) $input['api_base'] ), array( 'https', 'http' ) ) );
			if ( '' === $base ) {
				$clean['api_base'] = self::DEFAULT_API;
			} elseif ( self::is_allowed_base( $base ) ) {
				$clean['api_base'] = $base;
			} else {
				add_settings_error( self::OPTION, 'api_base', __( 'The API base URL must use https.', 'autoblog-sync' ) );
			}
		}

		// API key (write-only).
		if ( ! empty( $input['api_key_remove'] ) ) {
			$clean['api_key'] = '';
		} elseif ( isset( $input['api_key'] ) && '' !== trim( (string) $input['api_key'] ) ) {
			$key = trim( sanitize_text_field( (string) $input['api_key'] ) );
			if ( preg_match( '/^ab_pk_[A-Za-z0-9]{32}$/', $key ) ) {
				$clean['api_key'] = $key;
			} else {
				add_settings_error( self::OPTION, 'api_key', __( 'That API key does not look right. Keys start with ab_pk_ followed by 32 letters and numbers.', 'autoblog-sync' ) );
			}
		}

		// Webhook signing secret (write-only).
		if ( ! empty( $input['webhook_secret_remove'] ) ) {
			$clean['webhook_secret'] = '';
		} elseif ( isset( $input['webhook_secret'] ) && '' !== trim( (string) $input['webhook_secret'] ) ) {
			$secret = trim( sanitize_text_field( (string) $input['webhook_secret'] ) );
			if ( preg_match( '/^whsec_[A-Za-z0-9_\-]{16,128}$/', $secret ) ) {
				$clean['webhook_secret'] = $secret;
			} else {
				add_settings_error( self::OPTION, 'webhook_secret', __( 'That signing secret does not look right. Secrets start with whsec_.', 'autoblog-sync' ) );
			}
		}

		if ( isset( $input['post_status'] ) ) {
			$clean['post_status'] = in_array( $input['post_status'], array( 'draft', 'publish' ), true ) ? $input['post_status'] : 'draft';
		}

		if ( isset( $input['category'] ) ) {
			$category          = absint( $input['category'] );
			$clean['category'] = ( $category && term_exists( $category, 'category' ) ) ? $category : 0;
		}

		if ( isset( $input['author'] ) ) {
			$author          = absint( $input['author'] );
			$clean['author'] = ( $author && user_can( $author, 'edit_posts' ) ) ? $author : 0;
		}

		if ( isset( $input['canonical_mode'] ) ) {
			$clean['canonical_mode'] = in_array( $input['canonical_mode'], array( 'autoblog', 'wordpress' ), true ) ? $input['canonical_mode'] : 'autoblog';
		}

		return $clean;
	}

	/**
	 * Only https bases are accepted, except plain http on localhost.
	 *
	 * @param string $url URL to check.
	 * @return bool
	 */
	private static function is_allowed_base( $url ) {
		$scheme = wp_parse_url( $url, PHP_URL_SCHEME );
		$host   = wp_parse_url( $url, PHP_URL_HOST );
		if ( 'https' === $scheme ) {
			return true;
		}
		return 'http' === $scheme && in_array( $host, array( 'localhost', '127.0.0.1' ), true );
	}

	/**
	 * Last sync status.
	 *
	 * @return array
	 */
	public static function status() {
		$status = get_option( self::STATUS_OPTION, array() );
		return is_array( $status ) ? $status : array();
	}

	/**
	 * Merge new values into the sync status (not autoloaded).
	 *
	 * @param array $values Values to store.
	 */
	public static function update_status( array $values ) {
		update_option( self::STATUS_OPTION, array_merge( self::status(), $values ), false );
	}
}
