<?php
/**
 * Creates, updates and unpublishes WordPress posts from AutoBlog posts.
 *
 * @package AutoBlogSync
 */

defined( 'ABSPATH' ) || exit;

/**
 * Upserts posts keyed by the AutoBlog post id (post meta _autoblog_id).
 *
 * Meta written on every imported post:
 * - _autoblog_id          AutoBlog post id (the upsert key)
 * - _autoblog_slug        AutoBlog slug
 * - _autoblog_url         Canonical URL on the AutoBlog blog
 * - _autoblog_updated_at  updatedAt of the version we imported
 * - _autoblog_unpublished "1" while the post is unpublished on AutoBlog
 */
class AutoBlog_Importer {

	const META_ID          = '_autoblog_id';
	const META_SLUG        = '_autoblog_slug';
	const META_URL         = '_autoblog_url';
	const META_UPDATED_AT  = '_autoblog_updated_at';
	const META_UNPUBLISHED = '_autoblog_unpublished';

	/**
	 * Find the WordPress post imported from an AutoBlog id.
	 *
	 * @param string $autoblog_id AutoBlog post id.
	 * @return int Post ID or 0.
	 */
	public static function find_post_id( $autoblog_id ) {
		$autoblog_id = (string) $autoblog_id;
		if ( '' === $autoblog_id ) {
			return 0;
		}

		$query = new WP_Query(
			array(
				'post_type'              => 'post',
				// Trash is included so a post the editor deleted is not re-imported.
				'post_status'            => array( 'publish', 'draft', 'pending', 'private', 'future', 'trash' ),
				'meta_key'               => self::META_ID, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'             => $autoblog_id, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
				'posts_per_page'         => 1,
				'fields'                 => 'ids',
				'no_found_rows'          => true,
				'update_post_term_cache' => false,
				'suppress_filters'       => true,
			)
		);

		return $query->posts ? (int) $query->posts[0] : 0;
	}

	/**
	 * Whether a summary from GET /posts is new or changed since our last import.
	 *
	 * @param array $summary PostSummary.
	 * @return bool
	 */
	public static function needs_update( array $summary ) {
		$post_id = self::find_post_id( isset( $summary['id'] ) ? $summary['id'] : '' );
		if ( ! $post_id ) {
			return true;
		}
		if ( 'trash' === get_post_status( $post_id ) ) {
			return false;
		}
		if ( get_post_meta( $post_id, self::META_UNPUBLISHED, true ) ) {
			return true; // Listed again, so it was republished.
		}
		$stored = (string) get_post_meta( $post_id, self::META_UPDATED_AT, true );
		return ! isset( $summary['updatedAt'] ) || $stored !== (string) $summary['updatedAt'];
	}

	/**
	 * Create or update the WordPress post for an AutoBlog post.
	 *
	 * @param array $post        Full AutoBlog Post (html, faq, ...).
	 * @param bool  $skip_older  Ignore the payload when it is older than what we have (webhook retries can arrive out of order).
	 * @return array|WP_Error { post_id: int, action: created|updated|skipped }
	 */
	public static function upsert( array $post, $skip_older = false ) {
		foreach ( array( 'id', 'slug', 'title', 'html' ) as $field ) {
			if ( empty( $post[ $field ] ) || ! is_scalar( $post[ $field ] ) ) {
				/* translators: %s: field name */
				return new WP_Error( 'autoblog_invalid_post', sprintf( __( 'Post payload is missing "%s".', 'autoblog-sync' ), $field ) );
			}
		}

		$settings   = AutoBlog_Settings::all();
		$post_id    = self::find_post_id( $post['id'] );
		$updated_at = isset( $post['updatedAt'] ) ? (string) $post['updatedAt'] : '';

		if ( $post_id && 'trash' === get_post_status( $post_id ) ) {
			return array(
				'post_id' => $post_id,
				'action'  => 'skipped',
			);
		}

		if ( $post_id && $skip_older && '' !== $updated_at ) {
			$stored = (string) get_post_meta( $post_id, self::META_UPDATED_AT, true );
			if ( '' !== $stored && strtotime( $updated_at ) < strtotime( $stored ) ) {
				return array(
					'post_id' => $post_id,
					'action'  => 'skipped',
				);
			}
		}

		$postarr = array(
			'post_type'    => 'post',
			'post_title'   => sanitize_text_field( $post['title'] ),
			'post_name'    => sanitize_title( $post['slug'] ),
			'post_content' => wp_kses_post( (string) $post['html'] ) . self::faq_html( isset( $post['faq'] ) ? $post['faq'] : array() ),
			'post_excerpt' => isset( $post['description'] ) ? sanitize_textarea_field( (string) $post['description'] ) : '',
			'meta_input'   => array(
				self::META_ID          => sanitize_text_field( (string) $post['id'] ),
				self::META_SLUG        => sanitize_title( $post['slug'] ),
				self::META_URL         => isset( $post['url'] ) ? esc_url_raw( (string) $post['url'], array( 'https', 'http' ) ) : '',
				self::META_UPDATED_AT  => sanitize_text_field( $updated_at ),
				self::META_UNPUBLISHED => '',
			),
		);

		$published_ts = ! empty( $post['publishedAt'] ) ? strtotime( (string) $post['publishedAt'] ) : false;
		if ( $published_ts ) {
			$postarr['post_date_gmt'] = gmdate( 'Y-m-d H:i:s', $published_ts );
			$postarr['post_date']     = get_date_from_gmt( $postarr['post_date_gmt'] );
		}

		if ( $post_id ) {
			$postarr['ID'] = $post_id;
			// Keep the editor's status choice, except when we unpublished it ourselves.
			if ( get_post_meta( $post_id, self::META_UNPUBLISHED, true ) ) {
				$postarr['post_status'] = $settings['post_status'];
			}
			$action = 'updated';
		} else {
			$postarr['post_status'] = $settings['post_status'];
			// Configured author, else the user who clicked "Sync now" (cron/webhooks run as nobody).
			$author = $settings['author'] ? (int) $settings['author'] : get_current_user_id();
			if ( $author ) {
				$postarr['post_author'] = $author;
			}
			if ( $settings['category'] ) {
				$postarr['post_category'] = array( (int) $settings['category'] );
			}
			$action = 'created';
		}

		/**
		 * Filter the post array before it is saved.
		 *
		 * @param array $postarr Arguments for wp_insert_post().
		 * @param array $post    AutoBlog Post payload.
		 */
		$postarr = apply_filters( 'autoblog_sync_post_data', $postarr, $post );

		// wp_insert_post() expects slashed data.
		$result = $post_id
			? wp_update_post( wp_slash( $postarr ), true )
			: wp_insert_post( wp_slash( $postarr ), true );

		if ( is_wp_error( $result ) ) {
			return $result;
		}

		/**
		 * Fires after an AutoBlog post was created or updated.
		 *
		 * @param int    $post_id WordPress post ID.
		 * @param array  $post    AutoBlog Post payload.
		 * @param string $action  created|updated.
		 */
		do_action( 'autoblog_sync_post_saved', (int) $result, $post, $action );

		return array(
			'post_id' => (int) $result,
			'action'  => $action,
		);
	}

	/**
	 * Move the imported post back to draft (post.unpublished).
	 *
	 * @param array $data Payload data: id, slug, url.
	 * @return array|WP_Error
	 */
	public static function unpublish( array $data ) {
		$post_id = self::find_post_id( isset( $data['id'] ) ? $data['id'] : '' );
		if ( ! $post_id || 'trash' === get_post_status( $post_id ) ) {
			return array(
				'post_id' => 0,
				'action'  => 'ignored',
			);
		}

		$result = wp_update_post(
			array(
				'ID'          => $post_id,
				'post_status' => 'draft',
			),
			true
		);
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		update_post_meta( $post_id, self::META_UNPUBLISHED, '1' );

		return array(
			'post_id' => $post_id,
			'action'  => 'unpublished',
		);
	}

	/**
	 * FAQ as a heading and a definition list.
	 *
	 * @param mixed $faq List of { q, a }.
	 * @return string
	 */
	public static function faq_html( $faq ) {
		if ( ! is_array( $faq ) || ! $faq ) {
			return '';
		}

		$items = '';
		foreach ( $faq as $entry ) {
			if ( ! is_array( $entry ) || empty( $entry['q'] ) || empty( $entry['a'] ) ) {
				continue;
			}
			$items .= "\n<dt>" . esc_html( (string) $entry['q'] ) . '</dt>';
			$items .= "\n<dd>" . esc_html( (string) $entry['a'] ) . '</dd>';
		}

		if ( '' === $items ) {
			return '';
		}

		$heading = apply_filters( 'autoblog_sync_faq_heading', __( 'Frequently asked questions', 'autoblog-sync' ) );

		return "\n\n<h2 class=\"autoblog-faq-heading\">" . esc_html( $heading ) . "</h2>\n<dl class=\"autoblog-faq\">" . $items . "\n</dl>";
	}
}
