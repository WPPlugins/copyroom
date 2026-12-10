/* Copyroom: remembers that this person dismissed the Copyroom Pro notice on the Copyroom settings page. */
( function () {
	'use strict';
	document.addEventListener( 'click', function ( event ) {
		var button = event.target && event.target.closest ? event.target.closest( '.copyroom-upsell .notice-dismiss' ) : null;
		if ( ! button ) {
			return;
		}
		var box = button.closest( '.copyroom-upsell' );
		var url = box.getAttribute( 'data-url' );
		var nonce = box.getAttribute( 'data-nonce' );
		if ( ! url || ! nonce || ! window.fetch ) {
			return;
		}
		var body = new URLSearchParams();
		body.set( 'action', 'copyroom_dismiss_upsell' );
		body.set( 'nonce', nonce );
		window.fetch( url, { method: 'POST', credentials: 'same-origin', body: body } );
	}, true );
}() );
