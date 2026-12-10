// Which edition of the editor is being built. The Copyroom FREE plugin is built with COPYROOM_EDITION=free (see build/build.mjs): the
// build replaces this expression with a constant and drops everything behind it, and swaps the Pro parts (writing help, SEO fields, revisions,
// scheduling, interactive table options) for greyed-out placeholders, so no Pro interface code ships on WordPress.org. Every other build
// (the Pro plugin) leaves it undefined and gets the complete editor.
export const FREE = process.env.COPYROOM_EDITION === "free";
