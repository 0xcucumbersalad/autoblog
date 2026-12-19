<?php
/**
 * rel=canonical for imported posts.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * In "autoblog" mode an imported post declares the AutoBlog post URL as its
 * canonical, so search engines credit one copy. In "wordpress" mode nothing
 * is changed.
 *
 * - Yoast SEO:  wpseo_canonical filter.
 * - Rank Math:  rank_math/frontend/canonical filter.
 * - Otherwise:  core's rel_canonical is replaced by our tag in wp_head.
 */
class AutoBlog_Canonical {

	/**
	 * Register hooks.
	 */
	public static function init() {
		add_action( 'wp_head', array( __CLASS__, 'maybe_replace_core_canonical' ), 0 );
		add_filter( 'get_canonical_url', array( __CLASS__, 'filter_core_canonical' ), 10, 2 );
		add_filter( 'wpseo_canonical', array( __CLASS__, 'filter_seo_plugin_canonical' ), 20 );
		add_filter( 'rank_math/frontend/canonical', array( __CLASS__, 'filter_seo_plugin_canonical' ), 20 );
	}

	/**
	 * AutoBlog URL for a post when canonical override applies.
	 *
	 * @param int $post_id Post ID (0 = current queried post).
	 * @return string Empty when no override.
	 */
	public static function url_for( $post_id = 0 ) {
		if ( 'autoblog' !== AutoBlog_Settings::get( 'canonical_mode' ) ) {
			return '';
		}
		if ( ! $post_id ) {
			if ( ! is_singular( 'post' ) ) {
				return '';
			}
			$post_id = get_queried_object_id();
		}

		$url = (string) get_post_meta( $post_id, AutoBlog_Importer::META_URL, true );
		if ( '' === $url || ! in_array( wp_parse_url( $url, PHP_URL_SCHEME ), array( 'https', 'http' ), true ) ) {
			return '';
		}
		return $url;
	}

	/**
	 * Whether an SEO plugin prints the canonical tag itself.
	 *
	 * @return bool
	 */
	private static function seo_plugin_active() {
		return defined( 'WPSEO_VERSION' ) || class_exists( 'RankMath' );
	}

	/**
	 * Without an SEO plugin: swap core's tag for ours on imported posts.
	 */
	public static function maybe_replace_core_canonical() {
		if ( self::seo_plugin_active() ) {
			return;
		}
		$url = self::url_for();
		if ( '' === $url ) {
			return;
		}
		remove_action( 'wp_head', 'rel_canonical' );
		echo '<link rel="canonical" href="' . esc_url( $url ) . '" />' . "\n";
	}

	/**
	 * Core wp_get_canonical_url() (used by other plugins and themes).
	 *
	 * @param string  $canonical Canonical URL.
	 * @param WP_Post $post      Post.
	 * @return string
	 */
	public static function filter_core_canonical( $canonical, $post ) {
		$url = ( $post instanceof WP_Post && 'post' === $post->post_type ) ? self::url_for( $post->ID ) : '';
		return '' !== $url ? $url : $canonical;
	}

	/**
	 * Yoast / Rank Math canonical filters.
	 *
	 * @param string $canonical Canonical URL.
	 * @return string
	 */
	public static function filter_seo_plugin_canonical( $canonical ) {
		$url = self::url_for();
		return '' !== $url ? $url : $canonical;
	}
}
