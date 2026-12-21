"use client";

import { Component, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { $isLinkNode, $toggleLink } from "@lexical/link";
import { $isListNode, INSERT_ORDERED_LIST_COMMAND, INSERT_UNORDERED_LIST_COMMAND, ListItemNode, ListNode, REMOVE_LIST_COMMAND } from "@lexical/list";
import { $createHeadingNode, $createQuoteNode, $isHeadingNode, $isQuoteNode, HeadingNode, QuoteNode, type HeadingTagType } from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import { $findMatchingParent, $insertNodeToNearestRoot, mergeRegister } from "@lexical/utils";
import {
  $createParagraphNode, $getRoot, $getSelection, $isRangeSelection, $setSelection,
  CAN_REDO_COMMAND, CAN_UNDO_COMMAND, COMMAND_PRIORITY_LOW, FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND, HISTORY_PUSH_TAG, REDO_COMMAND, SELECTION_CHANGE_COMMAND, UNDO_COMMAND,
  type ElementFormatType, type LexicalNode, type RangeSelection, type TextFormatType,
} from "lexical";
import MediaLibrary from "./MediaLibrary";
import SharedMediaLibrary from "./SharedMediaLibrary";
import { cmsRequest } from "./request";
import { prepareRichDocument, richHref, richRecord } from "./rich-document";
import { editorDocument, JournalLinkNode, journalLinkReplacement, JournalUploadNode, SharedUploadPreview, storedDocument } from "./rich-nodes";
import type { SharedSelection } from "@/lib/dextery-media/placements";
import "./rich-editor.css";

export type RichEditorProps = { value: unknown; onChange: (value: unknown) => void; disabled?: boolean; sharedMedia?: boolean };

function ProtectedDocument({ problem, value }: { problem: string; value: unknown }) {
  let json = "";
  try { json = JSON.stringify(value, null, 2); } catch { /* Invalid input stays untouched. */ }
  return <div className="rich-editor-protected">
    <p role="alert">{problem}</p>
    <p>The editor has not replaced your document. Keep this content and contact the site administrator before editing.</p>
    {json ? <details><summary>View original document</summary><pre>{json}</pre></details> : null}
  </div>;
}

class EditorBoundary extends Component<{ value: unknown; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <ProtectedDocument value={this.props.value} problem="This document could not be opened safely. Editing is disabled." /> : this.props.children;
  }
}

function EditablePlugin({ disabled }: { disabled: boolean }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => { editor.setEditable(!disabled); }, [editor, disabled]);
  return null;
}

function nearestLink(node: LexicalNode | null): JournalLinkNode | null {
  if (!node) return null;
  const found = $isLinkNode(node) ? node : $findMatchingParent(node, $isLinkNode);
  return found instanceof JournalLinkNode ? found : null;
}

const formats: { type: TextFormatType; label: string }[] = [
  { type: "bold", label: "Bold" }, { type: "italic", label: "Italic" },
  { type: "underline", label: "Underline" }, { type: "strikethrough", label: "Strike" },
  { type: "code", label: "Code" }, { type: "subscript", label: "Subscript" },
  { type: "superscript", label: "Superscript" },
];

function Toolbar({ disabled, sharedMedia }: { disabled: boolean; sharedMedia: boolean }) {
  const [editor] = useLexicalComposerContext();
  const savedSelection = useRef<RangeSelection | null>(null);
  const [selection, setSelection] = useState({ block: "paragraph", alignment: "left", formats: [] as TextFormatType[], linked: false });
  const [undo, setUndo] = useState(false);
  const [redo, setRedo] = useState(false);
  const [picker, setPicker] = useState(false);
  const [sharedPicker, setSharedPicker] = useState(false);
  const [linkPanel, setLinkPanel] = useState(false);
  const [linkType, setLinkType] = useState<"custom" | "internal">("custom");
  const [url, setUrl] = useState("");
  const [posts, setPosts] = useState<{ id: string; title: string }[]>([]);
  const [documentId, setDocumentId] = useState("");
  const [newTab, setNewTab] = useState(false);
  const [linkError, setLinkError] = useState("");
  const existingFields = useRef<Record<string, unknown> | null>(null);
  const id = useId();

  useEffect(() => {
    function update() {
      const range = $getSelection();
      if (!$isRangeSelection(range)) return;
      savedSelection.current = range.clone();
      const node = range.anchor.getNode();
      const block = node.getTopLevelElement();
      const list = $findMatchingParent(node, $isListNode);
      setSelection({
        block: $isListNode(list) ? list.getListType() : $isHeadingNode(block) ? block.getTag() : $isQuoteNode(block) ? "quote" : "paragraph",
        alignment: block?.getFormatType() || "left",
        formats: formats.filter(item => range.hasFormat(item.type)).map(item => item.type),
        linked: Boolean(nearestLink(node)),
      });
    }
    editor.getEditorState().read(update);
    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) => { editorState.read(update); }),
      editor.registerCommand(SELECTION_CHANGE_COMMAND, () => { update(); return false; }, COMMAND_PRIORITY_LOW),
      editor.registerCommand(CAN_UNDO_COMMAND, value => { setUndo(value); return false; }, COMMAND_PRIORITY_LOW),
      editor.registerCommand(CAN_REDO_COMMAND, value => { setRedo(value); return false; }, COMMAND_PRIORITY_LOW),
    );
  }, [editor]);

  function run(action: () => void) {
    if (disabled) return;
    editor.update(() => {
      if (!$isRangeSelection($getSelection()) && savedSelection.current) $setSelection(savedSelection.current.clone());
      action();
    }, { tag: HISTORY_PUSH_TAG });
  }

  function changeBlock(block: string) {
    run(() => {
      if (block === "bullet") { editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined); return; }
      if (block === "number") { editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined); return; }
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
      const range = $getSelection();
      if ($isRangeSelection(range)) $setBlocksType(range, () => block === "quote" ? $createQuoteNode() : /^h[1-6]$/.test(block) ? $createHeadingNode(block as HeadingTagType) : $createParagraphNode());
    });
  }

  function openLink() {
    editor.getEditorState().read(() => {
      const current = $getSelection();
      const range = $isRangeSelection(current) ? current : savedSelection.current;
      const link = $isRangeSelection(range) ? nearestLink(range.anchor.getNode()) : null;
      const fields = link?.getFields() ?? null;
      existingFields.current = fields;
      const doc = richRecord(fields?.doc);
      const value = richRecord(doc?.value);
      setLinkType(fields?.linkType === "internal" ? "internal" : "custom");
      setUrl(typeof fields?.url === "string" ? fields.url : "");
      setDocumentId(typeof value?.id === "string" ? value.id : typeof doc?.value === "string" ? doc.value : "");
      setNewTab(fields?.newTab === true);
    });
    setLinkError("");
    setLinkPanel(true);
    setPicker(false);
  }

  useEffect(() => {
    if (!linkPanel || linkType !== "internal") return;
    let active = true;
    cmsRequest("/api/cms/documents/posts?live=1").then(result => {
      if (active && Array.isArray(result.docs)) setPosts(result.docs.map(({ id, title }) => ({ id, title })));
    }).catch(() => { if (active) setLinkError("Couldn’t load published posts. Reopen the link to retry."); });
    return () => { active = false; };
  }, [linkPanel, linkType]);

  function applyLink() {
    if (linkType === "custom" && !richHref(url)) { setLinkError("Enter an http, https, email, phone, or site-relative URL."); return; }
    if (linkType === "internal" && !posts.some(post => post.id === documentId)) { setLinkError("Choose a published post."); return; }
    run(() => {
      const range = $getSelection();
      if (!$isRangeSelection(range) || (range.isCollapsed() && !nearestLink(range.anchor.getNode()))) { setLinkError("Select the text you want to link, then choose Link."); return; }
      const previous = existingFields.current;
      const fields = linkType === "internal"
        ? { ...previous, linkType, newTab, doc: { relationTo: "posts", value: documentId } }
        : { ...previous, linkType, newTab, url: url.trim() };
      // Remove only the mutually exclusive destination on an explicit link edit.
      if (linkType === "internal") delete (fields as Record<string, unknown>).url;
      else delete (fields as Record<string, unknown>).doc;
      $toggleLink(linkType === "custom" ? url.trim() : "#", { target: newTab ? "_blank" : null, rel: newTab ? "noopener noreferrer" : null });
      const current = $getSelection();
      if ($isRangeSelection(current)) {
        for (const node of current.getNodes()) nearestLink(node)?.setFields(fields);
        nearestLink(current.anchor.getNode())?.setFields(fields);
      }
      setLinkPanel(false);
      setLinkError("");
    });
  }

  return <>
    <div className="rich-editor-toolbar" role="group" aria-label="Text formatting">
      <label className="rich-editor-block">Block
        <select value={selection.block} disabled={disabled} onChange={event => changeBlock(event.target.value)}>
          <option value="paragraph">Paragraph</option>
          {[1, 2, 3, 4, 5, 6].map(level => <option key={level} value={`h${level}`}>Heading {level}</option>)}
          <option value="quote">Quote</option><option value="bullet">Bullet list</option><option value="number">Numbered list</option>
        </select>
      </label>
      {formats.map(item => <button key={item.type} type="button" disabled={disabled} aria-pressed={selection.formats.includes(item.type)}
        onMouseDown={event => event.preventDefault()} onClick={() => run(() => { editor.dispatchCommand(FORMAT_TEXT_COMMAND, item.type); })}>{item.label}</button>)}
      <label>Align
        <select aria-label="Text alignment" value={selection.alignment} disabled={disabled} onChange={event => run(() => { editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, event.target.value as ElementFormatType); })}>
          <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justify</option><option value="start">Start</option><option value="end">End</option>
        </select>
      </label>
      <button type="button" disabled={disabled} aria-expanded={linkPanel} aria-controls={`${id}-link`} onMouseDown={event => event.preventDefault()} onClick={openLink}>{selection.linked ? "Edit link" : "Link"}</button>
      <button type="button" disabled={disabled || !selection.linked} onMouseDown={event => event.preventDefault()} onClick={() => run(() => { $toggleLink(null); })}>Remove link</button>
      <button type="button" disabled={disabled} aria-expanded={picker} aria-controls={`${id}-media`} onMouseDown={event => event.preventDefault()} onClick={() => { setPicker(!picker); setLinkPanel(false); }}>Insert media</button>
      <button type="button" disabled={disabled || !undo} onMouseDown={event => event.preventDefault()} onClick={() => { editor.dispatchCommand(UNDO_COMMAND, undefined); }}>Undo</button>
      <button type="button" disabled={disabled || !redo} onMouseDown={event => event.preventDefault()} onClick={() => { editor.dispatchCommand(REDO_COMMAND, undefined); }}>Redo</button>
    </div>
    {linkPanel ? <div className="rich-editor-link" id={`${id}-link`} role="group" aria-label="Link destination">
      <label>Destination<select value={linkType} disabled={disabled} onChange={event => setLinkType(event.target.value as "custom" | "internal")}><option value="custom">URL</option><option value="internal">Journal post</option></select></label>
      {linkType === "custom" ? <label>URL<input type="text" value={url} disabled={disabled} onChange={event => setUrl(event.target.value)} placeholder="https://…" /></label>
        : <label>Published post<select value={documentId} disabled={disabled} onChange={event => setDocumentId(event.target.value)}>
          <option value="">Choose a post</option>
          {posts.map(post => <option key={post.id} value={post.id}>{post.title}</option>)}
        </select></label>}
      <label className="rich-editor-checkbox"><input type="checkbox" checked={newTab} disabled={disabled} onChange={event => setNewTab(event.target.checked)} />Open in a new tab</label>
      <div><button type="button" disabled={disabled} onClick={applyLink}>Apply link</button> <button type="button" onClick={() => setLinkPanel(false)}>Cancel</button></div>
      {linkError ? <p role="alert">{linkError}</p> : null}
    </div> : null}
    {picker && !disabled ? <section className="rich-editor-picker" id={`${id}-media`} aria-label="Choose media for this document">
      <button type="button" onClick={() => setPicker(false)}>Close media picker</button>
      {sharedMedia ? <button type="button" aria-pressed={sharedPicker} onClick={() => setSharedPicker(value => !value)}>{sharedPicker ? "Show native media" : "Show shared media"}</button> : null}
      {sharedMedia && sharedPicker ? <SharedMediaLibrary onSelect={(item: SharedSelection) => {
        run(() => {
          if (!$getSelection()) $getRoot().selectEnd();
          $insertNodeToNearestRoot(new JournalUploadNode({ type: "upload", version: 3, relationTo: "shared-media", value: item.id, fields: { kind: item.kind } }));
        });
        setPicker(false);
      }} /> : <MediaLibrary onSelect={(mediaId: string) => {
        if (disabled || !/^[a-zA-Z0-9_-]+$/.test(mediaId)) return;
        run(() => {
          if (!$getSelection()) $getRoot().selectEnd();
          $insertNodeToNearestRoot(new JournalUploadNode({ type: "upload", version: 3, relationTo: "media", value: mediaId, fields: {} }));
        });
        setPicker(false);
      }} />}
    </section> : null}
  </>;
}

export default function RichEditor({ value, onChange, disabled = false, sharedMedia = false }: RichEditorProps) {
  // Intentionally sampled once. Autosave responses must not reset the document,
  // history or caret; the owning form should key this component by document ID.
  const [initial] = useState(() => ({ value, ...prepareRichDocument(value) }));
  const [failed, setFailed] = useState(false);
  const failure = useRef(false);
  const [config] = useState(() => ({
    namespace: "arnaud-journal",
    editable: !disabled,
    nodes: [HeadingNode, QuoteNode, ListNode, ListItemNode, JournalLinkNode, journalLinkReplacement, JournalUploadNode],
    editorState: initial.serialized ? editorDocument(initial.serialized) : undefined,
    onError: () => {
      // Lexical may recover internally by clearing malformed content. Never
      // report such a recovery to autosave as a legitimate user edit.
      failure.current = true;
      queueMicrotask(() => setFailed(true));
    },
    theme: {
      paragraph: "rich-editor-paragraph", quote: "rich-editor-quote", link: "rich-editor-anchor",
      text: { bold: "rich-editor-bold", italic: "rich-editor-italic", underline: "rich-editor-underline", strikethrough: "rich-editor-strike", underlineStrikethrough: "rich-editor-underline-strike", code: "rich-editor-code", subscript: "rich-editor-sub", superscript: "rich-editor-super" },
    },
  }));
  if (initial.problem || failed) return <ProtectedDocument value={initial.value} problem={initial.problem ?? "The editor encountered content it could not preserve safely. Editing is disabled."} />;
  return <EditorBoundary value={initial.value}>
    <SharedUploadPreview.Provider value={sharedMedia}><LexicalComposer initialConfig={config}>
      <div className="rich-editor" aria-disabled={disabled || undefined}>
        <Toolbar disabled={disabled} sharedMedia={sharedMedia} />
        <div className="rich-editor-writing">
          <RichTextPlugin contentEditable={<ContentEditable className="rich-editor-input" aria-label="Body" />} placeholder={<p className="rich-editor-placeholder">Write your entry…</p>} ErrorBoundary={LexicalErrorBoundary} />
        </div>
        <HistoryPlugin />
        <ListPlugin />
        <LinkPlugin validateUrl={url => Boolean(richHref(url))} />
        <EditablePlugin disabled={disabled} />
        <OnChangePlugin ignoreSelectionChange onChange={state => { if (!disabled && !failure.current) onChange(storedDocument(state.toJSON())); }} />
      </div>
    </LexicalComposer></SharedUploadPreview.Provider>
  </EditorBoundary>;
}
