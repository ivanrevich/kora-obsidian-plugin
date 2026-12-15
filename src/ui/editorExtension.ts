import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";

/**
 * The Kora box is a CodeMirror 6 *block widget* placed at the very end of
 * the document, i.e. right under the last line of the note. It lives inside
 * the editor (scrolls with the text) instead of a sidebar or separate pane.
 */

export const setBoxOpen = StateEffect.define<boolean>();

export interface BoxHost {
	/** the DOM element of the box for this editor (created once and reused) */
	mount(view: EditorView): HTMLElement;
	unmount(view: EditorView): void;
}

class BoxWidget extends WidgetType {
	constructor(private host: BoxHost) {
		super();
	}
	eq(other: WidgetType): boolean {
		// all instances are equal -> CodeMirror keeps the existing DOM (and its state)
		return other instanceof BoxWidget;
	}
	toDOM(view: EditorView): HTMLElement {
		return this.host.mount(view);
	}
	destroy(): void {
		/* DOM is owned by the controller and reused */
	}
	ignoreEvent(): boolean {
		// let inputs/buttons inside the box handle their own events
		return true;
	}
	get estimatedHeight(): number {
		return 160;
	}
}

interface BoxState {
	open: boolean;
	deco: DecorationSet;
}

function build(state: EditorState, open: boolean, widget: BoxWidget): DecorationSet {
	if (!open) return Decoration.none;
	return Decoration.set([Decoration.widget({ widget, block: true, side: 1 }).range(state.doc.length)]);
}

export function boxField(host: BoxHost): StateField<BoxState> {
	const widget = new BoxWidget(host);
	return StateField.define<BoxState>({
		create: () => ({ open: false, deco: Decoration.none }),
		update(value, tr) {
			let open = value.open;
			let toggled = false;
			for (const e of tr.effects) {
				if (e.is(setBoxOpen)) {
					open = e.value;
					toggled = true;
				}
			}
			if (!toggled && !tr.docChanged) return value;
			return { open, deco: build(tr.state, open, widget) };
		},
		provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
	});
}

export function boxExtension(host: BoxHost): { extension: Extension; field: StateField<BoxState> } {
	const field = boxField(host);
	return { extension: [field], field };
}
