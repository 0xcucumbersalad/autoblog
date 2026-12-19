<?php
/**
 * [autoblog_posts] shortcode: latest-posts widget.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Outputs the AutoBlog embed snippet:
 *
 *   <div data-autoblog data-key="ab_pk_..." data-limit="6" data-layout="list"></div>
 *   <script src="https://autoblog.app/embed.js" async></script>
 *
 * Usage: [autoblog_posts limit="6" layout="list|grid" show="date,description,readingTime" theme="inherit|light|dark"]
 *
 * The API key is a publishable, read-only key, so printing it in page
 * markup is expected (restrict it to your origins in the dashboard).
 */
class AutoBlog_Shortcode {

	const HANDLE = 'autoblog-embed';

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_shortcode( 'autoblog_posts', array( __CLASS__, 'render' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'register_script' ) );
		add_filter( 'script_loader_tag', array( __CLASS__, 'add_async' ), 10, 2 );
	}

	/**
	 * Register the embed script; it is enqueued only when the shortcode renders.
	 */
	public static function register_script() {
		wp_register_script(
			self::HANDLE,
			self::script_url(),
			array(),
			null, // phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- versioned by AutoBlog.
			array(
				'in_footer' => true,
				'strategy'  => 'async', // WordPress 6.3+; add_async() covers 6.0-6.2.
			)
		);
	}

	/**
	 * embed.js URL: same origin as the configured API base.
	 *
	 * @return string
	 */
	private static function script_url() {
		$base   = (string) AutoBlog_Settings::get( 'api_base' );
		$scheme = wp_parse_url( $base, PHP_URL_SCHEME );
		$host   = wp_parse_url( $base, PHP_URL_HOST );
		$port   = wp_parse_url( $base, PHP_URL_PORT );
		$url    = ( $scheme && $host )
			? $scheme . '://' . $host . ( $port ? ':' . $port : '' ) . '/embed.js'
			: 'https://autoblog.app/embed.js';

		/**
		 * Filter the embed script URL.
		 *
		 * @param string $url Script URL.
		 */
		return apply_filters( 'autoblog_sync_embed_script_url', $url );
	}

	/**
	 * Ensure the async attribute on WordPress versions without loading strategies.
	 *
	 * @param string $tag    Script tag.
	 * @param string $handle Script handle.
	 * @return string
	 */
	public static function add_async( $tag, $handle ) {
		if ( self::HANDLE !== $handle || false !== strpos( $tag, ' async' ) ) {
			return $tag;
		}
		return str_replace( ' src=', ' async src=', $tag );
	}

	/**
	 * Shortcode callback.
	 *
	 * @param array|string $atts Attributes.
	 * @return string
	 */
	public static function render( $atts ) {
		$atts = shortcode_atts(
			array(
				'limit'  => 6,
				'layout' => 'list',
				'show'   => '',
				'theme'  => '',
			),
			$atts,
			'autoblog_posts'
		);

		$key = (string) AutoBlog_Settings::get( 'api_key' );
		if ( '' === $key ) {
			return current_user_can( 'manage_options' )
				? '<p class="autoblog-notice">' . esc_html__( 'AutoBlog: add your API key in Settings → AutoBlog to show posts here.', 'autoblog-sync' ) . '</p>'
				: '';
		}

		$limit  = min( 24, max( 1, absint( $atts['limit'] ) ) );
		$layout = in_array( $atts['layout'], array( 'list', 'grid' ), true ) ? $atts['layout'] : 'list';

		$attrs = array(
			'data-key'    => $key,
			'data-limit'  => (string) $limit,
			'data-layout' => $layout,
		);

		if ( '' !== $atts['show'] ) {
			$show = array_intersect(
				array_map( 'trim', explode( ',', (string) $atts['show'] ) ),
				array( 'date', 'description', 'readingTime' )
			);
			if ( $show ) {
				$attrs['data-show'] = implode( ',', $show );
			}
		}

		if ( in_array( $atts['theme'], array( 'inherit', 'light', 'dark' ), true ) ) {
			$attrs['data-theme'] = $atts['theme'];
		}

		$base = untrailingslashit( (string) AutoBlog_Settings::get( 'api_base' ) );
		if ( AutoBlog_Settings::DEFAULT_API !== $base ) {
			$attrs['data-api'] = $base;
		}

		if ( ! wp_script_is( self::HANDLE, 'registered' ) ) {
			self::register_script();
		}
		wp_enqueue_script( self::HANDLE );

		$html = '<div data-autoblog';
		foreach ( $attrs as $name => $value ) {
			$html .= ' ' . $name . '="' . esc_attr( $value ) . '"';
		}
		return $html . '></div>';
	}
}
