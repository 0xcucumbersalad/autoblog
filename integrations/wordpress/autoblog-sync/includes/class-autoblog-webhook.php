<?php
/**
 * Webhook receiver: POST /wp-json/autoblog/v1/webhook
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Verifies the AutoBlog-Signature header and applies the event.
 *
 * The route is public (AutoBlog cannot log in to WordPress); authenticity
 * comes from the HMAC-SHA256 signature computed with the signing secret.
 */
class AutoBlog_Webhook {

	const REST_NAMESPACE = 'autoblog/v1';
	const ROUTE          = '/webhook';
	const TOLERANCE      = 300; // Seconds.
	const MAX_BODY       = 2097152; // 2 MB.

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'register_route' ) );
	}

	/**
	 * Public URL of the receiver, shown on the settings page.
	 *
	 * @return string
	 */
	public static function url() {
		return rest_url( self::REST_NAMESPACE . self::ROUTE );
	}

	/**
	 * Register the REST route.
	 */
	public static function register_route() {
		register_rest_route(
			self::REST_NAMESPACE,
			self::ROUTE,
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle' ),
				// Public on purpose: the request is authenticated by its signature in handle().
				'permission_callback' => '__return_true',
			)
		);
	}

	/**
	 * Handle a delivery.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public static function handle( WP_REST_Request $request ) {
		$secret = (string) AutoBlog_Settings::get( 'webhook_secret' );
		$raw    = (string) $request->get_body();

		if ( '' === $secret ) {
			return self::reply( 401, 'not_configured', 'Webhook signing secret is not configured.' );
		}
		if ( strlen( $raw ) > self::MAX_BODY ) {
			return self::reply( 413, 'too_large', 'Payload too large.' );
		}
		if ( ! self::verify_signature( (string) $request->get_header( 'autoblog_signature' ), $raw, $secret ) ) {
			return self::reply( 401, 'invalid_signature', 'Invalid or expired signature.' );
		}

		$payload = json_decode( $raw, true );
		if ( ! is_array( $payload ) || empty( $payload['event'] ) || ! isset( $payload['data'] ) || ! is_array( $payload['data'] ) ) {
			return self::reply( 400, 'invalid_payload', 'Malformed payload.' );
		}

		switch ( $payload['event'] ) {
			case 'post.published':
			case 'post.updated':
				$result = AutoBlog_Importer::upsert( $payload['data'], true );
				break;
			case 'post.unpublished':
				$result = AutoBlog_Importer::unpublish( $payload['data'] );
				break;
			default:
				// Unknown events are acknowledged so AutoBlog does not retry them.
				return self::reply( 200, 'ignored', 'Event ignored.' );
		}

		if ( is_wp_error( $result ) ) {
			AutoBlog_Settings::update_status( array( 'last_webhook_error' => $result->get_error_message() ) );
			// 500 makes AutoBlog retry the delivery.
			return self::reply( 500, 'import_failed', $result->get_error_message() );
		}

		AutoBlog_Settings::update_status(
			array(
				'last_webhook'       => time(),
				'last_webhook_event' => sanitize_key( str_replace( '.', '_', $payload['event'] ) ),
				'last_webhook_error' => '',
			)
		);

		return new WP_REST_Response(
			array(
				'received' => true,
				'action'   => $result['action'],
				'post_id'  => $result['post_id'],
			),
			200
		);
	}

	/**
	 * Verify "AutoBlog-Signature: t=<unix>,v1=<hex>".
	 *
	 * Signed content is "<t>.<raw body>", HMAC-SHA256 with the signing
	 * secret, hex encoded. Multiple v1 entries are accepted (secret rotation).
	 *
	 * @param string $header Header value.
	 * @param string $raw    Raw request body.
	 * @param string $secret Signing secret.
	 * @param int    $now    Current time (for tests).
	 * @return bool
	 */
	public static function verify_signature( $header, $raw, $secret, $now = null ) {
		$timestamp  = null;
		$signatures = array();

		foreach ( explode( ',', $header ) as $part ) {
			$pair = explode( '=', trim( $part ), 2 );
			if ( 2 !== count( $pair ) ) {
				continue;
			}
			if ( 't' === $pair[0] && ctype_digit( $pair[1] ) ) {
				$timestamp = $pair[1]; // Keep the exact string: it is part of the signed content.
			} elseif ( 'v1' === $pair[0] && preg_match( '/^[a-f0-9]{64}$/i', $pair[1] ) ) {
				$signatures[] = strtolower( $pair[1] );
			}
		}

		if ( null === $timestamp || ! $signatures ) {
			return false;
		}

		$now = null === $now ? time() : (int) $now;
		if ( abs( $now - (int) $timestamp ) > self::TOLERANCE ) {
			return false;
		}

		$expected = hash_hmac( 'sha256', $timestamp . '.' . $raw, $secret );

		$valid = false;
		foreach ( $signatures as $signature ) {
			// Check every entry (no early return) to keep timing uniform.
			if ( hash_equals( $expected, $signature ) ) {
				$valid = true;
			}
		}
		return $valid;
	}

	/**
	 * JSON error/ack response.
	 *
	 * @param int    $status  HTTP status.
	 * @param string $code    Machine code.
	 * @param string $message Message.
	 * @return WP_REST_Response
	 */
	private static function reply( $status, $code, $message ) {
		return new WP_REST_Response(
			array(
				'code'    => $code,
				'message' => $message,
			),
			$status
		);
	}
}
