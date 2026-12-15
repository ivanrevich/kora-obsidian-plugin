import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { boxField, setBoxOpen } from "../src/ui/editorExtension";

const host = { mount: () => ({}) as HTMLElement, unmount: () => undefined };

function widgetPositions(state: EditorState, field: ReturnType<typeof boxField>): number[] {
	const out: number[] = [];
	state.field(field).deco.between(0, state.doc.length, (from) => {
		out.push(from);
	});
	return out;
}

test("box widget sits at the end of the note and follows it", () => {
	const field = boxField(host);
	let state = EditorState.create({ doc: "# Note\nline 2", extensions: [field] });
	assert.deepEqual(widgetPositions(state, field), [], "closed by default");
	state = state.update({ effects: setBoxOpen.of(true) }).state;
	assert.deepEqual(widgetPositions(state, field), [state.doc.length]);
	state = state.update({ changes: { from: state.doc.length, insert: "\n\nmore text" } }).state;
	assert.deepEqual(widgetPositions(state, field), [state.doc.length], "still under the last line after inserting");
	state = state.update({ effects: setBoxOpen.of(false) }).state;
	assert.deepEqual(widgetPositions(state, field), []);
});
