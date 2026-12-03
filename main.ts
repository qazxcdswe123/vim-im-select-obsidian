/*
MIT License

Copyright (c) [2021] [Alonelur yinwenhan1998@gmail.com]

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { App, Plugin, PluginSettingTab, Setting, MarkdownView } from 'obsidian';

import { exec } from 'child_process';
import { promisify } from 'util';

const runCommand = promisify(exec);

interface VimImPluginSettings {
	defaultIM: string;
	obtainCmd: string;
	switchCmd: string;
	windowsDefaultIM: string;
	windowsObtainCmd: string;
	windowsSwitchCmd: string;
}

const DEFAULT_SETTINGS: VimImPluginSettings = {
	defaultIM: '',
	obtainCmd: '',
	switchCmd: '',
	windowsDefaultIM: '',
	windowsObtainCmd: '',
	windowsSwitchCmd: '',
}

type Mode = 'insert' | 'normal';
type ModeListener = (event: { mode?: string }) => void;

interface VimEditor {
	state: { vim?: { insertMode: boolean } };
	on(event: 'vim-mode-change', listener: ModeListener): void;
	off(event: 'vim-mode-change', listener: ModeListener): void;
}

export default class VimImPlugin extends Plugin {
	settings: VimImPluginSettings;
	private currentInsertIM = '';
	private previousMode?: Mode;
	private editor?: VimEditor;
	private pending = Promise.resolve();
	private unloaded = false;

	async onload() {
		await this.loadSettings();
		this.currentInsertIM = this.defaultIM;
		this.addSettingTab(new SampleSettingTab(this.app, this));

		const { workspace } = this.app;
		this.registerEvent(workspace.on('active-leaf-change', this.syncActiveEditor));
		workspace.onLayoutReady(this.syncActiveEditor);
	}

	private get defaultIM() {
		return process.platform === 'win32' ? this.settings.windowsDefaultIM : this.settings.defaultIM;
	}

	private syncActiveEditor = () => {
		if (this.unloaded) return;
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		// Obsidian exposes Vim events through its internal CodeMirror adapter.
		const editor: VimEditor | undefined = view?.getMode() === 'source'
			? (view as any).sourceMode?.cmEditor?.cm?.cm
			: undefined;
		if (editor !== this.editor) {
			this.editor?.off('vim-mode-change', this.onVimModeChanged);
			this.editor = editor;
			editor?.on('vim-mode-change', this.onVimModeChanged);
		}
		const vim = editor?.state?.vim;
		if (vim && !(vim.insertMode && this.previousMode === 'insert')) {
			this.setMode(vim.insertMode ? 'insert' : 'normal');
		}
	};

	private onVimModeChanged: ModeListener = ({ mode }) => {
		if (!mode) return;
		const next = mode === 'insert' ? 'insert' : 'normal';
		if (next !== this.previousMode) this.setMode(next);
	};

	private setMode(mode: Mode) {
		const rememberIM = mode === 'normal' && this.previousMode !== 'normal';
		this.previousMode = mode;
		// A fast return to Insert must wait for both the read and the switch to Normal.
		this.pending = this.pending.then(async () => {
			if (this.unloaded) return;
			const windows = process.platform === 'win32';
			const obtain = windows ? this.settings.windowsObtainCmd : this.settings.obtainCmd;
			if (rememberIM && obtain) {
				try {
					const { stdout } = await runCommand(obtain);
					this.currentInsertIM = stdout.trim() || this.currentInsertIM;
				} catch (error) {
					console.error('Vim IM Select could not read the input method', error);
				}
			}
			const im = mode === 'insert' ? this.currentInsertIM : this.defaultIM;
			const command = windows ? this.settings.windowsSwitchCmd : this.settings.switchCmd;
			if (!this.unloaded && command && (mode === 'normal' || im)) {
				await runCommand(command.replace('{im}', () => im));
			}
		}).catch(error => console.error('Vim IM Select could not switch the input method', error));
	}

	onunload() {
		this.unloaded = true;
		this.editor?.off('vim-mode-change', this.onVimModeChanged);
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

}

class SampleSettingTab extends PluginSettingTab {
	plugin: VimImPlugin;

	constructor(app: App, plugin: VimImPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		containerEl.empty();

		containerEl.createEl('h2', { text: 'Vim IM Select Settings.' });

		containerEl.createEl('h3', { text: 'Settings for default platform.' });
		new Setting(containerEl)
			.setName('Default IM')
			.setDesc('IM for normal mode')
			.addText(text => text
				.setPlaceholder('Default IM')
				.setValue(this.plugin.settings.defaultIM)
				.onChange(async (value) => {
					console.debug('Default IM: ' + value);
					this.plugin.settings.defaultIM = value;
					await this.plugin.saveSettings();
				}));
		new Setting(containerEl)
			.setName('Obtaining Command')
			.setDesc('Command for obtaining current IM(must be excutable)')
			.addText(text => text
				.setPlaceholder('Obtaining Command')
				.setValue(this.plugin.settings.obtainCmd)
				.onChange(async (value) => {
					console.debug('Obtain Cmd: ' + value);
					this.plugin.settings.obtainCmd = value;
					await this.plugin.saveSettings();
				}));
		new Setting(containerEl)
			.setName('Switching Command')
			.setDesc('Command for switching to specific IM(must be excutable)')
			.addText(text => text
				.setPlaceholder('Use {im} as placeholder of IM')
				.setValue(this.plugin.settings.switchCmd)
				.onChange(async (value) => {
					console.debug('Switch Cmd: ' + value);
					this.plugin.settings.switchCmd = value;
					await this.plugin.saveSettings();
				}));

		containerEl.createEl('h3', { text: 'Settings for Windows platform.' });
		new Setting(containerEl)
			.setName('Windows Default IM')
			.setDesc('IM for normal mode')
			.addText(text => text
				.setPlaceholder('Default IM')
				.setValue(this.plugin.settings.windowsDefaultIM)
				.onChange(async (value) => {
					console.debug('Default IM: ' + value);
					this.plugin.settings.windowsDefaultIM = value;
					await this.plugin.saveSettings();
				}));
		new Setting(containerEl)
			.setName('Obtaining Command on Windows')
			.setDesc('Command for obtaining current IM(must be excutable)')
			.addText(text => text
				.setPlaceholder('Obtaining Command')
				.setValue(this.plugin.settings.windowsObtainCmd)
				.onChange(async (value) => {
					console.debug('Obtain Cmd: ' + value);
					this.plugin.settings.windowsObtainCmd = value;
					await this.plugin.saveSettings();
				}));
		new Setting(containerEl)
			.setName('Switching Command on Windows')
			.setDesc('Command for switching to specific IM(must be excutable)')
			.addText(text => text
				.setPlaceholder('Use {im} as placeholder of IM')
				.setValue(this.plugin.settings.windowsSwitchCmd)
				.onChange(async (value) => {
					console.debug('Switch Cmd: ' + value);
					this.plugin.settings.windowsSwitchCmd = value;
					await this.plugin.saveSettings();
				}));
	}
}
