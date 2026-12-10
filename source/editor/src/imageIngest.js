"use client";

/**
 * Tiptap extension for safe drag-and-drop and clipboard image ingestion.
 * Automatically uploads dropped images and clipboard screenshots to the
 * WordPress Media Library, and auto-sideloads Google Docs image URLs.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { acceptFile, classifyImageSrc, dataUrlToFile } from "./mediaIngest";

export const imageIngestPluginKey = new PluginKey("imageIngest");

export const ImageIngest = Extension.create({
  name: "imageIngest",

  addOptions() {
    return {
      client: null,
      postId: null,
      getPostId: null,
      onUploadStart: () => {},
      onUploadEnd: () => {},
      onError: () => {},
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    const sideloading = new Set();
    const failedUrls = new Set();
    let activeUploads = 0;
    let viewRef = null;

    const startUpload = () => {
      activeUploads++;
      if (activeUploads === 1) {
        options.onUploadStart();
      }
    };

    const endUpload = () => {
      activeUploads = Math.max(0, activeUploads - 1);
      if (activeUploads === 0) {
        options.onUploadEnd();
      }
    };

    const getPostId = () => {
      return (options.getPostId ? options.getPostId() : options.postId) || null;
    };

    return [
      new Plugin({
        key: imageIngestPluginKey,
        view(editorView) {
          viewRef = editorView;
          return {
            destroy() {
              viewRef = null;
            },
          };
        },
        props: {
          handleDrop(view, event, slice, moved) {
            // Don't intercept internal block dragging!
            if (moved) return false;
            const files = event.dataTransfer && event.dataTransfer.files;
            if (!files || !files.length) return false;

            const imageFiles = Array.from(files).filter(f => f.type.startsWith("image/"));
            if (!imageFiles.length) return false;

            event.preventDefault();
            const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
            const dropPos = coords ? coords.pos : view.state.selection.from;

            imageFiles.forEach(async (file, idx) => {
              const check = acceptFile(file);
              if (!check.ok) {
                options.onError(check.reason);
                return;
              }
              if (!options.client || !options.client.uploadMedia) return;

              startUpload();
              try {
                const media = await options.client.uploadMedia(file, { postId: getPostId() });
                if (viewRef && viewRef.state) {
                  const node = viewRef.state.schema.nodes.wpImage.create({
                    attributes: {
                      id: media.id,
                      url: media.url,
                      alt: "",
                      sizeSlug: media.size_slug || "large",
                      linkDestination: "none",
                    },
                  });
                  // Insert at current selection or safe end position
                  const safePos = Math.min(dropPos + idx, viewRef.state.doc.content.size);
                  const tr = viewRef.state.tr.insert(safePos, node);
                  viewRef.dispatch(tr);
                }
              } catch (err) {
                options.onError(err);
              } finally {
                endUpload();
              }
            });

            return true;
          },

          handlePaste(view, event, slice) {
            const clipboard = event.clipboardData;
            if (!clipboard) return false;

            // A bare URL pasted over selected text turns that text into a link.
            const pastedText = (clipboard.getData("text/plain") || "").trim();
            if (/^https?:\/\/[^\s]+$/.test(pastedText) && !view.state.selection.empty && view.state.schema.marks.link) {
              const { from, to } = view.state.selection;
              event.preventDefault();
              view.dispatch(view.state.tr.addMark(from, to, view.state.schema.marks.link.create({ href: pastedText })));
              return true;
            }

            // If the user pasted rich HTML (e.g. from Word, Excel, Google Docs), let the editor's
            // HTML transform handle the formatted text and paragraphs instead of forcing an image!
            const html = clipboard.getData("text/html");
            const hasRichHtml = html && (html.includes("<p") || html.includes("<table") || html.includes("<ul") || html.includes("<ol"));
            if (hasRichHtml) {
              return false;
            }

            const files = clipboard.files;
            if (files && files.length > 0) {
              const imageFiles = Array.from(files).filter(f => f.type.startsWith("image/"));
              if (imageFiles.length > 0) {
                event.preventDefault();
                imageFiles.forEach(async (file) => {
                  const check = acceptFile(file);
                  if (!check.ok) {
                    options.onError(check.reason);
                    return;
                  }
                  if (!options.client || !options.client.uploadMedia) return;

                  startUpload();
                  try {
                    const media = await options.client.uploadMedia(file, { postId: getPostId() });
                    if (viewRef && viewRef.state) {
                      const node = viewRef.state.schema.nodes.wpImage.create({
                        attributes: {
                          id: media.id,
                          url: media.url,
                          alt: "",
                          sizeSlug: media.size_slug || "large",
                          linkDestination: "none",
                        },
                      });
                      const tr = viewRef.state.tr.replaceSelectionWith(node);
                      viewRef.dispatch(tr);
                    }
                  } catch (err) {
                    options.onError(err);
                  } finally {
                    endUpload();
                  }
                });
                return true;
              }
            }
            return false;
          },
        },

        appendTransaction(transactions, oldState, newState) {
          // Detect newly pasted wpImage nodes with googleusercontent or data URIs that need permanent sideloading
          if (!transactions.some(tr => tr.docChanged)) return null;
          if (!options.client) return null;
          if (!viewRef || !viewRef.editable) return null;

          const toSideload = [];
          newState.doc.descendants((node, pos) => {
            if (node.type.name === "wpImage") {
              const attrs = (node.attrs && node.attrs.attributes) || {};
              const url = attrs.url || "";
              const id = attrs.id;
              if ((!id || id === 0) && url && !failedUrls.has(url) && !sideloading.has(url)) {
                const kind = classifyImageSrc(url);
                if (kind === "google" || kind === "data") {
                  toSideload.push({ pos, node, url, kind, alt: attrs.alt || "" });
                }
              }
            }
          });

          if (toSideload.length > 0) {
            toSideload.forEach(({ url, kind, alt }) => {
              sideloading.add(url);
              (async () => {
                startUpload();
                try {
                  let media = null;
                  if (kind === "data") {
                    const file = dataUrlToFile(url, "pasted-image.png");
                    if (file && options.client.uploadMedia) {
                      media = await options.client.uploadMedia(file, { postId: getPostId(), alt });
                    }
                  } else if (kind === "google" && options.client.sideloadMedia) {
                    media = await options.client.sideloadMedia(url, { postId: getPostId(), alt });
                  }

                  if (media && media.id) {
                    const currentDoc = viewRef ? viewRef.state.doc : null;
                    if (viewRef && currentDoc) {
                      let tr = viewRef.state.tr;
                      let found = false;
                      currentDoc.descendants((n, p) => {
                        if (n.type.name === "wpImage") {
                          const a = (n.attrs && n.attrs.attributes) || {};
                          if (a.url === url) {
                            tr = tr.setNodeMarkup(p, undefined, {
                              ...n.attrs,
                              attributes: {
                                ...a,
                                id: media.id,
                                url: media.url,
                                sizeSlug: media.size_slug || a.sizeSlug || "large",
                              },
                            });
                            found = true;
                          }
                        }
                      });
                      if (found) {
                        tr.setMeta("addToHistory", false);
                        viewRef.dispatch(tr);
                      }
                    }
                  } else {
                    failedUrls.add(url);
                  }
                } catch (e) {
                  failedUrls.add(url);
                } finally {
                  sideloading.delete(url);
                  endUpload();
                }
              })();
            });
          }
          return null;
        },
      }),
    ];
  },
});
