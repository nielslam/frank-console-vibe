import {
  CSP_NONCE,
  Component,
  ElementRef,
  ViewEncapsulation,
  afterRenderEffect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Range, editor } from 'monaco-editor/editor';
import 'monaco-editor/features/find/register';
import 'monaco-editor/features/folding/register';
import 'monaco-editor/languages/definitions/xml/register';
import monacoStyles from '../../node_modules/monaco-editor/min/vs/editor/editor.main.css' with {
  loader: 'text',
};

globalThis.MonacoEnvironment ??= {
  getWorker: () => new Worker(new URL('./xml-editor.worker', import.meta.url), { type: 'module' }),
};

@Component({
  selector: 'app-xml-editor',
  template: '<div #host class="xml-editor-host"></div>',
  styleUrl: './xml-editor.css',
  encapsulation: ViewEncapsulation.None,
})
export class XmlEditor {
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private readonly nonce = inject(CSP_NONCE);
  readonly xml = input.required<string>();
  readonly highlight = input.required<[number, number] | null>();
  readonly label = input.required<string>();

  constructor() {
    afterRenderEffect((onCleanup) => {
      const host = this.host().nativeElement;
      // Keep the stylesheet with the lazy editor chunk so initialization needs no CSS request.
      const style = host.ownerDocument.createElement('style');
      if (this.nonce) style.nonce = this.nonce;
      style.textContent = monacoStyles;
      host.ownerDocument.head.append(style);
      onCleanup(() => style.remove());

      const model = editor.createModel(this.xml(), 'xml');
      const view = editor.create(host, {
        model,
        ariaLabel: this.label(),
        readOnly: true,
        domReadOnly: true,
        // Tab moves focus out of the editor instead of trapping keyboard users (Ctrl+M toggles).
        tabFocusMode: true,
        automaticLayout: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        renderLineHighlight: 'none',
        fontFamily: getComputedStyle(host).getPropertyValue('--font-mono'),
        fontSize: 12,
      });
      onCleanup(() => {
        view.dispose();
        model.dispose();
      });

      const range = this.highlight();
      if (range) {
        view.createDecorationsCollection([
          {
            range: new Range(range[0], 1, range[1], 1),
            options: { isWholeLine: true, className: 'xml-adapter-highlight' },
          },
        ]);
        view.revealLineInCenter(range[0]);
      }
    });
  }
}
