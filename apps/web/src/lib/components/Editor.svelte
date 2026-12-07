<script lang="ts">
	import { onMount } from 'svelte';
	import { basicSetup } from 'codemirror';
	import { python } from '@codemirror/lang-python';
	import { javascript } from '@codemirror/lang-javascript';
	import { Compartment, EditorState, StateEffect, StateField, RangeSetBuilder } from '@codemirror/state';
	import { Decoration, EditorView, GutterMarker, gutter, lineNumbers, type DecorationSet } from '@codemirror/view';
	import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
	import { kotlin } from '@codemirror/legacy-modes/mode/clike';
	import { tags as t } from '@lezer/highlight';

	interface Marks {
		ran: number | null;
		next: number | null;
		error: number | null;
		linked: number[];
		lit: number[];
	}

	let {
		code = $bindable(),
		ran = null,
		next = null,
		error = null,
		linked = [],
		linking = false,
		lang = 'python',
		onLine
	}: {
		code: string;
		ran?: number | null;
		next?: number | null;
		error?: number | null;
		linked?: number[];
		linking?: boolean;
		lang?: 'python' | 'typescript' | 'kotlin';
		onLine?: (line: number) => void;
	} = $props();

	const language = new Compartment();
	const langExt = (l: string) => (l === 'typescript' ? javascript({ typescript: true }) : l === 'kotlin' ? StreamLanguage.define(kotlin) : python());

	let host: HTMLDivElement;
	let view: EditorView | undefined;

	const setMarks = StateEffect.define<Marks>();
	const marksField = StateField.define<Marks>({
		create: () => ({ ran: null, next: null, error: null, linked: [], lit: [] }),
		update(v, tr) {
			for (const e of tr.effects) if (e.is(setMarks)) return e.value;
			return v;
		}
	});

	const lineDeco = EditorView.decorations.compute([marksField], (state): DecorationSet => {
		const m = state.field(marksField);
		const b = new RangeSetBuilder<Decoration>();
		const lines = new Map<number, string[]>();
		const add = (n: number | null, cls: string) => {
			if (n == null || n < 1 || n > state.doc.lines) return;
			lines.set(n, [...(lines.get(n) ?? []), cls]);
		};
		add(m.ran, 'cm-ran');
		add(m.next, 'cm-next');
		add(m.error, 'cm-err');
		for (const l of m.linked) add(l, 'cm-linked');
		for (const [n, cls] of [...lines].sort((a, c) => a[0] - c[0])) {
			const line = state.doc.line(n);
			b.add(line.from, line.from, Decoration.line({ class: cls.join(' ') }));
		}
		return b.finish();
	});

	class Arrow extends GutterMarker {
		kind: 'ran' | 'err' | 'link';
		constructor(kind: 'ran' | 'err' | 'link') {
			super();
			this.kind = kind;
		}
		eq(o: Arrow) {
			return o.kind === this.kind;
		}
		toDOM() {
			const s = document.createElement('span');
			s.className = `cm-arrow cm-arrow-${this.kind}`;
			s.textContent = this.kind === 'ran' ? '➜' : this.kind === 'err' ? '✕' : '●';
			s.setAttribute('aria-label', this.kind === 'ran' ? 'line that just ran' : this.kind === 'err' ? 'error' : 'linked');
			return s;
		}
	}
	const RAN = new Arrow('ran');
	const ERR = new Arrow('err');
	const LINK = new Arrow('link');

	const pointerGutter = gutter({
		class: 'cm-pointer-gutter',
		lineMarker(v, line) {
			const m = v.state.field(marksField);
			const n = v.state.doc.lineAt(line.from).number;
			if (m.error === n) return ERR;
			if (m.ran === n) return RAN;
			if (m.linked.includes(n)) return LINK;
			return null;
		},
		lineMarkerChange: (u) => u.transactions.some((tr) => tr.effects.some((e) => e.is(setMarks))),
		initialSpacer: () => RAN,
		domEventHandlers: {
			mousedown(v, line) {
				onLine?.(v.state.doc.lineAt(line.from).number);
				return false;
			}
		}
	});

	// Tapping a line number links it too (basicSetup's line-number gutter is reused, not doubled).
	const numberClicks = lineNumbers({
		domEventHandlers: {
			mousedown(v, line) {
				if (!onLine || !linking) return false;
				onLine(v.state.doc.lineAt(line.from).number);
				return true;
			}
		}
	});

	const highlight = HighlightStyle.define([
		{ tag: t.keyword, color: '#ff9fbf' },
		{ tag: [t.definitionKeyword, t.controlKeyword], color: '#ff9fbf' },
		{ tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#8fd3ff' },
		{ tag: t.definition(t.variableName), color: '#ffd796' },
		{ tag: [t.className, t.typeName], color: '#b79bff' },
		{ tag: [t.number, t.bool, t.null], color: '#ffb547' },
		{ tag: t.string, color: '#9be3b4' },
		{ tag: t.comment, color: '#6f7a96', fontStyle: 'italic' },
		{ tag: t.operator, color: '#c9c3b8' },
		{ tag: t.self, color: '#ff9fbf', fontStyle: 'italic' }
	]);

	const theme = EditorView.theme(
		{
			'&': { backgroundColor: 'transparent', color: 'var(--text)', height: '100%', fontSize: '13.5px' },
			'.cm-content': { fontFamily: 'var(--mono)', padding: '10px 0', caretColor: 'var(--amber)' },
			'.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
			'.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted)', border: 'none' },
			'.cm-activeLine': { backgroundColor: 'rgba(255,255,255,0.025)' },
			'.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text-2)' },
			'.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(108,182,255,0.25) !important' },
			'.cm-cursor': { borderLeftColor: 'var(--amber)' },
			'.cm-ran': { backgroundColor: 'rgba(255,181,71,0.14)', boxShadow: 'inset 3px 0 0 var(--amber)' },
			'.cm-next': { outline: '1px dashed rgba(255,181,71,0.45)', outlineOffset: '-1px' },
			'.cm-err': { backgroundColor: 'rgba(255,122,122,0.16)', boxShadow: 'inset 3px 0 0 var(--red)' },
			'.cm-linked': { backgroundImage: 'linear-gradient(90deg, rgba(183,155,255,0.12), transparent)' },
			'.cm-pointer-gutter': { width: '22px', cursor: 'pointer' },
			'.cm-arrow': { display: 'inline-block', width: '18px', textAlign: 'center', transition: 'transform var(--dur) var(--ease)' },
			'.cm-arrow-ran': { color: 'var(--amber)' },
			'.cm-arrow-err': { color: 'var(--red)' },
			'.cm-arrow-link': { color: 'var(--violet)', fontSize: '9px' },
			'.cm-tooltip': { background: 'var(--panel-2)', border: '1px solid var(--line-2)' }
		},
		{ dark: true }
	);

	onMount(() => {
		view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: code,
				extensions: [
					pointerGutter,
					basicSetup,
					numberClicks,
					language.of(langExt(lang)),
					syntaxHighlighting(highlight),
					theme,
					marksField,
					lineDeco,
					EditorState.tabSize.of(4),
					EditorView.updateListener.of((u) => {
						if (u.docChanged) code = u.state.doc.toString();
					}),
					EditorView.contentAttributes.of({ 'aria-label': 'Code' })
				]
			})
		});
		return () => view?.destroy();
	});

	$effect(() => {
		const l = lang;
		view?.dispatch({ effects: language.reconfigure(langExt(l)) });
	});

	// Outside changes to the code (loading an example) replace the document.
	$effect(() => {
		const c = code;
		if (view && view.state.doc.toString() !== c) {
			view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: c } });
		}
	});

	$effect(() => {
		const marks: Marks = { ran, next, error, linked: [...linked], lit: [] };
		if (!view) return;
		view.dispatch({ effects: setMarks.of(marks) });
		const target = error ?? ran;
		if (target && target <= view.state.doc.lines) {
			const line = view.state.doc.line(target);
			view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'nearest', yMargin: 40 }) });
		}
	});
</script>

<div class="editor" class:linking bind:this={host}></div>

<style>
	.editor {
		height: 100%;
		min-height: 0;
		overflow: hidden;
	}
	.editor :global(.cm-editor) {
		height: 100%;
	}
	.editor :global(.cm-editor.cm-focused) {
		outline: none;
	}
	.editor.linking :global(.cm-pointer-gutter) {
		background: rgba(183, 155, 255, 0.08);
	}
</style>
