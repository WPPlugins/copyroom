<?php
/**
 * Reviews, help and sharing, within the WordPress.org guidelines. For administrators only:
 *
 * - two plain links, "Rate Copyroom" and "Get help or send feedback", in the plugin's row on the Plugins screen and on the settings page;
 * - a share card on the settings page, made of plain links (the page itself contacts no outside service);
 * - a request for a review, on the Copyroom home and the settings page, that waits for two weeks of use and five published posts or pages
 *   saved in Copyroom, and can be put off or switched off for good (remembered for each person).
 *
 * All of it is hidden while the Copyroom Pro plugin is active.
 *
 * @package Copyroom
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Copyroom_Feedback {

	const SHARE_URL   = 'https://wordpress.org/plugins/copyroom/';
	const REVIEW_URL  = 'https://wordpress.org/support/plugin/copyroom/reviews/#new-post';
	const SUPPORT_URL = 'https://wordpress.org/support/plugin/copyroom/';

	/** Option: when this site first ran a version of Copyroom that keeps track (unix time). */
	const FIRST_SEEN = 'copyroom_first_seen';

	/** User meta: this person's answer to the review request. 'never', or the unix time until which it stays hidden. */
	const CHOICE_META = 'copyroom_review_choice';

	/** Post meta: this post or page was saved as published from the Copyroom editor. */
	const PUBLISHED_META = '_copyroom_published';

	const MIN_DAYS   = 14;
	const MIN_POSTS  = 5;
	const LATER_DAYS = 30;

	public static function init() {
		add_action( 'admin_init', array( __CLASS__, 'remember_first_seen' ) );
		add_action( 'copyroom_editor_post_saved', array( __CLASS__, 'note_saved' ) );
		if ( Copyroom_Upgrade::pro_active() ) {
			return;
		}
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
		add_filter( 'plugin_row_meta', array( __CLASS__, 'row_meta' ), 10, 2 );
		add_filter( 'copyroom_editor_config', array( __CLASS__, 'editor_config' ) );
		add_action( 'copyroom_settings_after_form', array( __CLASS__, 'render' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
	}

	/** Starts the clock once: on activation, or for a site that already had Copyroom, on the first admin page after the update. */
	public static function remember_first_seen() {
		if ( ! get_option( self::FIRST_SEEN ) ) {
			update_option( self::FIRST_SEEN, time() );
		}
	}

	/** Called after the Copyroom editor saved a post. Marks it once it is published, so each post counts one time. */
	public static function note_saved( $post_id ) {
		if ( 'publish' === get_post_status( $post_id ) ) {
			update_post_meta( $post_id, self::PUBLISHED_META, 1 );
		}
	}

	/** True when at least MIN_POSTS published posts or pages were saved in Copyroom. */
	private static function enough_posts() {
		$ids = get_posts(
			array(
				'post_type'      => Copyroom_Editor_API::post_types(),
				'post_status'    => 'publish',
				'meta_key'       => self::PUBLISHED_META, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- a handful of IDs, only for an administrator who has not answered yet.
				'posts_per_page' => self::MIN_POSTS,
				'fields'         => 'ids',
			)
		);
		return count( $ids ) >= self::MIN_POSTS;
	}

	/** Whether the signed-in person should see the review request now. */
	public static function review_wanted() {
		if ( Copyroom_Upgrade::pro_active() || ! current_user_can( 'manage_options' ) ) {
			return false;
		}
		$choice = (string) get_user_meta( get_current_user_id(), self::CHOICE_META, true );
		if ( 'never' === $choice || (int) $choice > time() ) {
			return false;
		}
		$first = (int) get_option( self::FIRST_SEEN );
		if ( ! $first || time() - $first < self::MIN_DAYS * DAY_IN_SECONDS ) {
			return false;
		}
		return self::enough_posts();
	}

	public static function routes() {
		register_rest_route(
			'copyroom/v1/manage',
			'/review',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'save_choice' ),
				'permission_callback' => array( __CLASS__, 'may_answer' ),
			)
		);
	}

	/** Administrators only. WordPress checks the REST nonce before a cookie sign-in counts at all. */
	public static function may_answer() {
		return current_user_can( 'manage_options' );
	}

	/** Remembers this person's answer: "review" and "never" hide the request for good, "later" for LATER_DAYS days. */
	public static function save_choice( WP_REST_Request $req ) {
		$choice = $req->get_param( 'choice' );
		if ( ! in_array( $choice, array( 'review', 'later', 'never' ), true ) ) {
			return new WP_Error( 'copyroom_bad_choice', 'Unknown choice.', array( 'status' => 400 ) );
		}
		update_user_meta( get_current_user_id(), self::CHOICE_META, 'later' === $choice ? time() + self::LATER_DAYS * DAY_IN_SECONDS : 'never' );
		return rest_ensure_response( array( 'ok' => true ) );
	}

	/** Tells the Copyroom home to show the review request. */
	public static function editor_config( $config ) {
		if ( self::review_wanted() ) {
			$config['review'] = array( 'url' => self::REVIEW_URL );
		}
		return $config;
	}

	/** A link that opens in a new tab and says so to screen readers. */
	private static function new_tab_link( $url, $text, $css_class = '' ) {
		return '<a' . ( $css_class ? ' class="' . esc_attr( $css_class ) . '"' : '' ) . ' href="' . esc_url( $url ) . '" target="_blank" rel="noopener noreferrer">' . esc_html( $text ) . '<span class="screen-reader-text"> ' . esc_html__( '(opens in a new tab)', 'copyroom' ) . '</span></a>';
	}

	/** The two help links under the plugin's description on the Plugins screen. */
	public static function row_meta( $links, $file ) {
		if ( plugin_basename( COPYROOM_FILE ) === $file && current_user_can( 'manage_options' ) ) {
			$links[] = self::new_tab_link( self::REVIEW_URL, __( 'Rate Copyroom', 'copyroom' ) );
			$links[] = self::new_tab_link( self::SUPPORT_URL, __( 'Get help or send feedback', 'copyroom' ) );
		}
		return $links;
	}

	/** The card styles and script, only on Copyroom's own settings page. */
	public static function assets() {
		global $plugin_page;
		if ( ! isset( $plugin_page ) || Copyroom_Settings::PAGE !== $plugin_page || ! current_user_can( 'manage_options' ) ) {
			return;
		}
		wp_enqueue_style( 'copyroom-feedback', COPYROOM_URL . 'assets/css/copyroom-feedback.css', array(), COPYROOM_VERSION );
		wp_enqueue_script( 'copyroom-feedback', COPYROOM_URL . 'assets/js/copyroom-feedback.js', array(), COPYROOM_VERSION, array( 'in_footer' => true ) );
	}

	/** Below the settings form: the review request (when due), the share card and the help links. */
	public static function render() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		if ( self::review_wanted() ) {
			?>
			<div class="card copyroom-card copyroom-review" data-url="<?php echo esc_url( rest_url( 'copyroom/v1/manage/review' ) ); ?>" data-nonce="<?php echo esc_attr( wp_create_nonce( 'wp_rest' ) ); ?>">
				<h2><?php esc_html_e( 'Would you review Copyroom?', 'copyroom' ); ?></h2>
				<p><?php esc_html_e( 'You have published a few pieces with Copyroom. A short, honest review on WordPress.org helps other writers decide whether to try it.', 'copyroom' ); ?></p>
				<p class="copyroom-actions">
					<a class="button button-primary" data-copyroom-review="review" href="<?php echo esc_url( self::REVIEW_URL ); ?>" target="_blank" rel="noopener noreferrer"><?php esc_html_e( 'Leave a review', 'copyroom' ); ?><span class="screen-reader-text"> <?php esc_html_e( '(opens in a new tab)', 'copyroom' ); ?></span></a>
					<button type="button" class="button" data-copyroom-review="later"><?php esc_html_e( 'Maybe later', 'copyroom' ); ?></button>
					<button type="button" class="button-link" data-copyroom-review="never"><?php esc_html_e( 'No thanks', 'copyroom' ); ?></button>
				</p>
			</div>
			<?php
		}
		self::render_share();
		?>
		<p class="copyroom-help-links">
			<?php
			echo wp_kses_post( self::new_tab_link( self::REVIEW_URL, __( 'Rate Copyroom', 'copyroom' ) ) );
			echo ' <span aria-hidden="true">|</span> ';
			echo wp_kses_post( self::new_tab_link( self::SUPPORT_URL, __( 'Get help or send feedback', 'copyroom' ) ) );
			?>
		</p>
		<?php
	}

	/** Plain links to tell someone about Copyroom: nothing is loaded from or sent to those services until the person clicks. */
	private static function render_share() {
		$address = rawurlencode( self::SHARE_URL );
		$subject = __( 'A writing editor for WordPress you might like', 'copyroom' );
		/* translators: %s: the address of Copyroom on WordPress.org */
		$body     = sprintf( __( 'I thought you might like Copyroom, a quiet writing editor for WordPress: %s', 'copyroom' ), self::SHARE_URL );
		$mail     = 'mailto:?subject=' . rawurlencode( $subject ) . '&body=' . rawurlencode( $body );
		$networks = array(
			'LinkedIn' => 'https://www.linkedin.com/sharing/share-offsite/?url=' . $address,
			'X'        => 'https://x.com/intent/tweet?url=' . $address,
			'Facebook' => 'https://www.facebook.com/sharer/sharer.php?u=' . $address,
		);
		?>
		<div class="card copyroom-card copyroom-share">
			<h2><?php esc_html_e( 'Tell someone about Copyroom', 'copyroom' ); ?></h2>
			<p><?php esc_html_e( 'Know someone who writes on WordPress? Send them the link.', 'copyroom' ); ?></p>
			<p>
				<label class="screen-reader-text" for="copyroom-share-url"><?php esc_html_e( 'Link to Copyroom', 'copyroom' ); ?></label>
				<input id="copyroom-share-url" type="url" class="large-text code" dir="ltr" readonly value="<?php echo esc_url( self::SHARE_URL ); ?>">
			</p>
			<p class="copyroom-actions">
				<button type="button" class="button" data-copyroom-copy="copyroom-share-url" data-copied="<?php esc_attr_e( 'Link copied.', 'copyroom' ); ?>" data-failed="<?php esc_attr_e( 'The link is selected. Copy it with your keyboard.', 'copyroom' ); ?>"><?php esc_html_e( 'Copy link', 'copyroom' ); ?></button>
				<a class="button" href="<?php echo esc_url( $mail ); ?>"><?php esc_html_e( 'Email a friend', 'copyroom' ); ?></a>
				<?php
				foreach ( $networks as $name => $url ) {
					echo wp_kses_post( self::new_tab_link( $url, $name, 'button' ) );
				}
				?>
			</p>
			<p class="copyroom-share-status" role="status" aria-live="polite"></p>
		</div>
		<?php
	}
}
