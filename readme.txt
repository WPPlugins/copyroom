=== Copyroom – Distraction-Free Writing Editor for Blogs ===
Contributors: contactwpwarden
Tags: blog, writing, editor, distraction-free, word-processor
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.1.3
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Distraction-free writing editor for WordPress blogs. Write full screen like a word processor, paste from Word or Google Docs and publish clean blocks.

== Description ==

Copyroom is a distraction-free writing editor for WordPress blogs. It gives bloggers, authors, writers and content teams a calm, full screen place to write, like a word processor inside WordPress, so they never have to learn wp-admin. Choose who writes in it, and when they add or edit a post or page WordPress sends them there instead of the standard editor.

https://youtu.be/RTto9IEP3O4

= Features =

* A full screen that feels like a word processor, with a menu bar, outline, word count and a ruler
* A focus mode for writers: it dims everything except the paragraph you are writing and keeps your line in the middle of the screen
* Paste from Microsoft Word, Google Docs and other editors, and keep your headings, lists, links, bold and italic. Pictures embedded in the pasted text or stored by Google are copied into your Media Library (other pictures are not)
* A content table with search, sort, filters by status and category, and one-click status changes and category moves for one post or many (dark and light themes)
* Preview your draft on your own site at desktop, tablet and phone widths, without publishing
* Works with blog posts, pages and custom post types
* Saves your writing as standard Gutenberg blocks, so nothing is lost when you open the post in the standard editor
* Elementor pages open as a list of text fields, so the layout cannot be broken (other page builders open read-only)
* Tables that look the same in the editor and on your site, with a width you choose (full, 75, 66, 50, 33 or 25 percent)
* Assigned writer roles, and an idle time-out that signs a writer out after a quiet period
* Uses WordPress's own permissions on every request: a writer who cannot publish cannot publish here
* No account and no tracking. The only outside requests are the two listed under External services below

Everything in this plugin is free and fully working. Nothing is locked behind a trial.

= Who it is for =

Bloggers, authors, writers and content teams who want to write without wp-admin getting in the way. Writers need only the Copyroom screen, while administrators keep control of who may use it. Agencies that hand sites to clients can use Copyroom Pro (see the FAQ).

== Screenshots ==

1. The Copyroom home: your content in a table you can search, sort and filter (dark theme).
2. The same table in the light theme.
3. The editor: a quiet page with a menu bar, outline and one toolbar.
4. Preview: the draft on your own site, with computer, tablet and phone widths.
5. Copyroom > Settings: choose who writes and how long before an idle sign-out.
6. Columns and a table in the Copyroom editor.
7. The same post in the standard WordPress block editor: it opens as normal blocks.
8. The editor in Arabic, laid out right to left.

== Installation ==

1. Install and activate Copyroom.
2. Go to Copyroom > Settings and pick the roles that write in Copyroom.
3. Writers with those roles now open Copyroom when they add or edit a post. Administrators keep the standard editor and get an "Edit in Copyroom" link.

== Frequently Asked Questions ==

= Does it replace the block editor? =
No. It sits beside it. Posts saved in Copyroom open normally in the block editor.

= Does it send my content anywhere? =
No. Your writing stays on your site. The plugin only makes two kinds of outside request, both described under External services: it downloads a picture from Google when a writer pastes from Google Docs, and the editor shows YouTube or Vimeo previews when a writer adds an embed.

= Is there a paid version? =
Yes. Copyroom Pro is a separate plugin, sold on our website (https://copyroom.ink/), for teams and agencies. Nothing in this free plugin is locked or switched off to push an upgrade. The free plugin shows a plain description page under Copyroom > Copyroom Pro, a link in its row on the Plugins screen, and one notice on the Copyroom settings page that you can dismiss. Administrators also see links to rate Copyroom or get help, a small card for sharing it on the settings page, and, later on, a request for a review (see the next question). All of it disappears while Copyroom Pro is active.

= Will it ask me for a review? =
Only administrators are asked, and not right away. The request appears on the Copyroom home and settings page after you have had Copyroom for two weeks and published at least five posts or pages with it. Choose "Maybe later" to hide it for 30 days, or "No thanks" to hide it for good. The sharing buttons are plain links: nothing is sent anywhere unless you click one.

= Why do other plugins' banners not show on Copyroom's screens? =
On Copyroom's own screens it hides the tips and promotions that other plugins add, so writers can focus. It keeps WordPress's own notices, notices marked as errors or warnings, and ones that mention security. All of them still show on your other admin screens.

= Is it a word processor for WordPress? =
It works like one. You get a full screen page with a menu bar, a toolbar, an outline, a word count and a ruler, much like Google Docs or Word. What you write is saved as normal WordPress blocks.

= Can I paste from Word or Google Docs? =
Yes. Paste from Microsoft Word, Google Docs or another editor and Copyroom keeps your headings, lists, links, bold and italic. Pictures in the pasted text from Google are copied into your Media Library.

= How do I turn on focus mode? =
Open the Copyroom editor and choose Zen focus mode in the View menu (Ctrl+Alt+F, or Cmd+Alt+F on a Mac). It dims the other paragraphs and keeps the line you are writing in the middle of the screen. To hide the menus as well, press Ctrl+Shift+F (Cmd+Shift+F on a Mac).

= Can I use it with my page builder? =
Elementor pages open in text mode. Divi and other builders open read-only.

= How do I get support? =
Use the support forum: https://wordpress.org/support/plugin/copyroom/. The developer reads the replies there.

= Which languages does it come in? =
English, French, German and Arabic, including right-to-left layout. Each writer sees Copyroom in the language set in their own WordPress profile. If that language is not one of these four, Copyroom shows English.

= Where is my writing stored? =
In your own WordPress database, as normal posts and pages. Nothing is stored anywhere else.

== Source code and build ==

The editor screen (assets/copyroom-editor.js and assets/copyroom-editor.css) is built with esbuild from the human-readable source in the source/ folder of this plugin: the exact files that go into the bundle, the build script and a package.json that pins every library version. To rebuild:

1. cd source
2. npm install
3. cd plugins/build && COPYROOM_ONLY=free node build.mjs

The rebuilt files are byte for byte the same as the ones in assets/. See source/README.md.

Third-party libraries in the bundle, all under the MIT licence except DOMPurify (MPL-2.0 or Apache-2.0): Tiptap (https://github.com/ueberdosis/tiptap), ProseMirror (https://github.com/ProseMirror), DOMPurify (https://github.com/cure53/DOMPurify), linkifyjs (https://github.com/nfrasser/linkifyjs), fast-equals, orderedmap, rope-sequence, w3c-keyname, and use-sync-external-store. React and React DOM are not bundled: the editor uses the copies WordPress itself provides. The full list with exact versions, licences and source addresses is in source/THIRD-PARTY.txt.

== External services ==

Copyroom does not track anyone, has no account and sends none of your writing to any server. It makes two kinds of outside request, and only when a writer does the action described.

= Google (image download when pasting from Google Docs) =
When a writer pastes text from Google Docs, the pasted text can point to pictures stored by Google. So that the pictures stay on your site, your server downloads each picture once and adds it to your Media Library. Your server only contacts these Google hosts: *.googleusercontent.com, docs.google.com and drive.google.com. What is sent: a normal request for the picture address that came with the paste (so Google sees your server's IP address). No writing, user name or other site data is sent. When: only at the moment of pasting, never in the background. Google's terms: https://policies.google.com/terms and privacy policy: https://policies.google.com/privacy

= YouTube and Vimeo (embed previews in the editor) =
When a writer adds or opens a video embed, the editor shows a live preview in a frame loaded from YouTube (www.youtube-nocookie.com, the privacy-enhanced address) or Vimeo (player.vimeo.com). What is sent: the writer's browser asks that service for the video, so the service sees the writer's IP address and browser details, as it would on any page with an embedded video. No other site data is sent by Copyroom. When: only while a writer has an embed in the open document. YouTube terms: https://www.youtube.com/t/terms and Google privacy policy: https://policies.google.com/privacy. Vimeo terms: https://vimeo.com/terms and privacy policy: https://vimeo.com/privacy

== Changelog ==

= 0.1.3 =
* Changed: clearer plugin description and tags.
* Changed: to change the email address on your Copyroom profile page you now also enter your current password. This protects your account if someone else is at your screen.
* Fixed: your profile no longer shows or uses a profile picture address when pictures are switched off under Settings > Discussion.
* Fixed: the alt text box of an image now saves as you type, so the checklist before publishing is right straight away.
* Changed: the intro line of the checklist before publishing is shorter and makes no promises about search results.
* Updated: the bundled DOMPurify library, which cleans pasted and previewed content, to version 3.5.1.

= 0.1.2 =
* New: after two weeks and five published posts or pages, administrators are asked whether they would like to review Copyroom. You can put it off or say no for good.
* New: a card on the settings page to share Copyroom with someone, by link, email, LinkedIn, X or Facebook.
* New: "Rate Copyroom" and "Get help or send feedback" links on the Plugins screen and the settings page.

= 0.1.1 =
* More messages now show on Copyroom's own screens: WordPress's own notices, and other plugins' notices that are marked as errors or warnings or that mention security. Tips and promotions from other plugins are still hidden there.

= 0.1.0 =
* First release: editor, content table, preview, assigned writer roles, idle time-out and a notice that reminds writers to save. Table width option. French, German and Arabic text for what writers and visitors see.

== Upgrade Notice ==

= 0.1.3 =
Changing your email address on the profile page now asks for your current password. Small fixes to the alt text box and the profile picture. Your writing is not affected.

= 0.1.2 =
Adds links to get help, rate or share Copyroom, and a review request for administrators that you can dismiss for good. Your writing is not affected.

= 0.1.1 =
Copyroom's screens now show WordPress's own notices, and other notices marked as errors or warnings or that mention security.
