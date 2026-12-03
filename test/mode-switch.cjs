const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { promisify } = require('node:util');
const { runInNewContext } = require('node:vm');

test('opening a Normal editor and immediately pressing i restores the last Insert IM', async () => {
	const commands = [];
	let im = 'en';
	// Yield before reading so an unordered switch can overwrite the input method.
	function exec() {}
	exec[promisify.custom] = async command => {
		commands.push(command);
		if (command === 'read') {
			await new Promise(resolve => setImmediate(resolve));
			return { stdout: im + '\n' };
		}
		im = command;
	};

	const bundle = { exports: {} };
	runInNewContext(readFileSync(require.resolve('../main.js'), 'utf8'), {
		module: bundle, process, console,
		require(name) {
			if (name === 'child_process') return { exec };
			if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {} };
			return require(name);
		},
	});

	const plugin = new bundle.exports.default();
	plugin.settings = {
		defaultIM: 'en', obtainCmd: 'read', switchCmd: '{im}',
		windowsDefaultIM: 'en', windowsObtainCmd: 'read', windowsSwitchCmd: '{im}',
	};
	const cm = {};
	plugin.app = { workspace: { getActiveViewOfType: () => ({
		getMode: () => 'source', sourceMode: { cmEditor: { cm } },
	}) } };
	function openFile(insertMode) {
		cm.cm = Object.assign(new EventEmitter(), { state: { vim: { insertMode } } });
		plugin.syncActiveEditor();
	}

	openFile(true);
	await plugin.pending;
	for (const input of ['zh', 'en']) {
		im = input;
		commands.length = 0;
		const oldEditor = cm.cm;
		openFile(false);
		cm.cm.emit('vim-mode-change', { mode: 'insert' });
		oldEditor.emit('vim-mode-change', { mode: 'normal' });
		await plugin.pending;
		assert.deepEqual(commands, ['read', 'en', input]);
		assert.equal(im, input);
	}
});
