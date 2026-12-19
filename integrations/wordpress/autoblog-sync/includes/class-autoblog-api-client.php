<?php
/**
 * Minimal client for the AutoBlog public Content API.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Read-only HTTP client: GET /posts and GET /posts/{slug}.
 */
class AutoBlog_Api_Client {

	/**
	 * API base URL without trailing slash.
	 *
	 * @var string
	 */
	private $base;

	/**
	 * Publishable API key (ab_pk_...).
	 *
	 * @var string
	 */
	private $key;

	/**
	 * Constructor.
	 *
	 * @param string $base API base URL.
	 * @param string $key  API key.
	 */
	public function __construct( $base, $key ) {
		$this->base = untrailingslashit( (string) $base );
		$this->key  = (string) $key;
	}

	/**
	 * Client built from the saved settings.
	 *
	 * @return AutoBlog_Api_Client
	 */
	public static function from_settings() {
		return new self( AutoBlog_Settings::get( 'api_base' ), AutoBlog_Settings::get( 'api_key' ) );
	}

	/**
	 * One page of post summaries, newest first.
	 *
	 * @param int $page  Page number (1-based).
	 * @param int $limit Page size, 1-50.
	 * @return array|WP_Error { data: array, page, limit, total, hasMore }
	 */
	public function list_posts( $page = 1, $limit = 50 ) {
		return $this->get(
			'/posts',
			array(
				'page'  => max( 1, (int) $page ),
				'limit' => min( 50, max( 1, (int) $limit ) ),
			)
		);
	}

	/**
	 * A full post (html, markdown, faq).
	 *
	 * @param string $slug Post slug.
	 * @return array|WP_Error Post object.
	 */
	public function get_post( $slug ) {
		$body = $this->get( '/posts/' . rawurlencode( (string) $slug ) );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		if ( ! isset( $body['data'] ) || ! is_array( $body['data'] ) ) {
			return new WP_Error( 'autoblog_bad_response', __( 'The API returned an unexpected response.', 'autoblog-sync' ) );
		}
		return $body['data'];
	}

	/**
	 * Perform a GET request and decode the JSON body.
	 *
	 * Errors carry the HTTP status in their data (array( 'status' => 429 ))
	 * so callers can stop early on 401 and 429.
	 *
	 * @param string $path  Path under the base URL.
	 * @param array  $query Query arguments.
	 * @return array|WP_Error
	 */
	private function get( $path, array $query = array() ) {
		if ( '' === $this->key ) {
			return new WP_Error( 'autoblog_no_key', __( 'Add your AutoBlog API key first.', 'autoblog-sync' ), array( 'status' => 401 ) );
		}

		$url = $this->base . $path;
		if ( $query ) {
			$url = add_query_arg( $query, $url );
		}

		$response = wp_remote_get(
			$url,
			array(
				'timeout'     => 15,
				'redirection' => 2,
				'user-agent'  => 'AutoBlogSync/' . AUTOBLOG_SYNC_VERSION . '; WordPress/' . get_bloginfo( 'version' ),
				'headers'     => array(
					'Authorization' => 'Bearer ' . $this->key,
					'Accept'        => 'application/json',
				),
			)
		);

		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'autoblog_http', sprintf( /* translators: %s: error message */ __( 'Could not reach AutoBlog: %s', 'autoblog-sync' ), $response->get_error_message() ) );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$body = json_decode( wp_remote_retrieve_body( $response ), true );

		if ( $code >= 200 && $code < 300 ) {
			if ( ! is_array( $body ) ) {
				return new WP_Error( 'autoblog_bad_response', __( 'The API returned invalid JSON.', 'autoblog-sync' ), array( 'status' => $code ) );
			}
			return $body;
		}

		$api_message = ( is_array( $body ) && isset( $body['error']['message'] ) ) ? sanitize_text_field( $body['error']['message'] ) : '';

		switch ( $code ) {
			case 401:
				$message = __( 'AutoBlog rejected the API key (401). Check that it is correct and has not been revoked.', 'autoblog-sync' );
				break;
			case 403:
				$message = __( 'This API key is restricted to other origins (403).', 'autoblog-sync' );
				break;
			case 404:
				$message = __( 'Not found (404).', 'autoblog-sync' );
				break;
			case 429:
				$retry   = (int) wp_remote_retrieve_header( $response, 'retry-after' );
				$message = $retry
					/* translators: %d: seconds */
					? sprintf( __( 'Rate limited by AutoBlog (429). Retry in %d seconds.', 'autoblog-sync' ), $retry )
					: __( 'Rate limited by AutoBlog (429).', 'autoblog-sync' );
				break;
			default:
				/* translators: %d: HTTP status code */
				$message = sprintf( __( 'AutoBlog API error (HTTP %d).', 'autoblog-sync' ), $code );
		}

		if ( '' !== $api_message && 401 !== $code ) {
			$message .= ' ' . $api_message;
		}

		return new WP_Error( 'autoblog_api_' . $code, $message, array( 'status' => $code ) );
	}
}
