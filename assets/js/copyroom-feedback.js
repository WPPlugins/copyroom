/* Copyroom settings page: the answers to the review request, and the "Copy link" button of the share card. */
( function () {
	'use strict';

	function answer( control ) {
		var box = control.closest( '.copyroom-review' );
		var url = box.getAttribute( 'data-url' );
		var nonce = box.getAttribute( 'data-nonce' );
		if ( url && nonce && window.fetch ) {
			window.fetch( url, {
				method: 'POST',
				credentials: 'same-origin',
				keepalive: true,
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
				body: JSON.stringify( { choice: control.getAttribute( 'data-copyroom-review' ) } )
			} );
		}
		// Hidden a moment later: a link that is removed during its own click does not open.
		window.setTimeout( function () {
			box.remove();
		}, 0 );
	}

	function copy( button ) {
		var field = document.getElementById( button.getAttribute( 'data-copyroom-copy' ) );
		var status = button.closest( '.copyroom-share' ).querySelector( '.copyroom-share-status' );
		function say( ok ) {
			status.textContent = button.getAttribute( ok ? 'data-copied' : 'data-failed' );
		}
		// The older way, for sites without https: select the address and ask the browser to copy it.
		function selectAndCopy() {
			var ok = false;
			field.focus();
			field.select();
			try {
				ok = document.execCommand( 'copy' );
			} catch ( e ) {
				ok = false;
			}
			say( ok );
		}
		if ( window.navigator.clipboard && window.isSecureContext ) {
			window.navigator.clipboard.writeText( field.value ).then( function () {
				say( true );
			}, selectAndCopy );
		} else {
			selectAndCopy();
		}
	}

	document.addEventListener( 'click', function ( event ) {
		if ( ! event.target || ! event.target.closest ) {
			return;
		}
		var choice = event.target.closest( '.copyroom-review [data-copyroom-review]' );
		if ( choice ) {
			answer( choice );
			return;
		}
		var button = event.target.closest( '.copyroom-share [data-copyroom-copy]' );
		if ( button ) {
			copy( button );
		}
	} );
}() );
