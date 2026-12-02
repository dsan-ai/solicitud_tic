import { html, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';

export interface FieldBaseOptions {
  readonly id: string;
  readonly label: string;
  readonly required?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
}

export interface InputFieldOptions extends FieldBaseOptions {
  readonly type?: 'text' | 'email' | 'password' | 'tel' | 'number' | 'date';
  readonly value: string | number;
  readonly placeholder?: string;
  readonly autocomplete?: string;
  readonly inputmode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  readonly min?: number;
  readonly max?: number;
  readonly maxlength?: number;
  readonly readonly?: boolean;
  readonly sanitize?: (value: string) => string;
  readonly onInput?: (value: string) => void;
}

export function renderInputField(opts: InputFieldOptions): TemplateResult {
  const errId = opts.error ? `${opts.id}-err` : '';
  const hintId = opts.hint ? `${opts.id}-hint` : '';
  const describedBy = [errId, hintId].filter(Boolean).join(' ') || undefined;

  return html`
    <div class="field">
      <label class="field-label" for=${opts.id}>
        ${opts.label}${opts.required ? html`<span class="req-mark" aria-hidden="true">*</span>` : ''}
      </label>
      <input
        class="input"
        id=${opts.id}
        name=${opts.id}
        type=${opts.type ?? 'text'}
        .value=${String(opts.value)}
        placeholder=${opts.placeholder ?? ''}
        autocomplete=${opts.autocomplete ?? 'off'}
        inputmode=${opts.inputmode ?? 'text'}
        ?required=${Boolean(opts.required)}
        ?readonly=${Boolean(opts.readonly)}
        min=${opts.min !== undefined ? String(opts.min) : ''}
        max=${opts.max !== undefined ? String(opts.max) : ''}
        maxlength=${opts.maxlength !== undefined ? String(opts.maxlength) : ''}
        aria-invalid=${opts.error ? 'true' : 'false'}
        aria-describedby=${describedBy ?? ''}
        @input=${(e: Event) => {
          const target = e.currentTarget as HTMLInputElement;
          const nextValue = opts.sanitize ? opts.sanitize(target.value) : target.value;
          if (nextValue !== target.value) {
            target.value = nextValue;
          }
          opts.onInput?.(nextValue);
        }}
      />
      ${opts.hint ? html`<span class="field-hint" id=${hintId}>${opts.hint}</span>` : ''}
      ${opts.error ? html`<span class="field-error" id=${errId}>${opts.error}</span>` : ''}
    </div>
  `;
}

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectFieldOptions extends FieldBaseOptions {
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly placeholderOption?: string;
  readonly onChange: (value: string) => void;
}

export function renderSelectField(opts: SelectFieldOptions): TemplateResult {
  const errId = opts.error ? `${opts.id}-err` : '';
  const hintId = opts.hint ? `${opts.id}-hint` : '';
  const describedBy = [errId, hintId].filter(Boolean).join(' ') || undefined;

  return html`
    <div class="field">
      <label class="field-label" for=${opts.id}>
        ${opts.label}${opts.required ? html`<span class="req-mark" aria-hidden="true">*</span>` : ''}
      </label>
      <select
        class="select"
        id=${opts.id}
        name=${opts.id}
        ?required=${Boolean(opts.required)}
        aria-invalid=${opts.error ? 'true' : 'false'}
        aria-describedby=${describedBy ?? ''}
        @change=${(e: Event) => {
          const target = e.currentTarget as HTMLSelectElement;
          opts.onChange(target.value);
        }}
      >
        <option
          value=""
          .selected=${live(opts.value === '')}
          ?selected=${opts.value === ''}
        >
          ${opts.placeholderOption ?? '-- Seleccionar --'}
        </option>
        ${opts.options.map(
          (o) =>
            html`<option
              value=${o.value}
              .selected=${live(opts.value === o.value)}
              ?selected=${opts.value === o.value}
            >
              ${o.label}
            </option>`
        )}
      </select>
      ${opts.hint ? html`<span class="field-hint" id=${hintId}>${opts.hint}</span>` : ''}
      ${opts.error ? html`<span class="field-error" id=${errId}>${opts.error}</span>` : ''}
    </div>
  `;
}

export interface TextareaFieldOptions extends FieldBaseOptions {
  readonly value: string;
  readonly rows?: number;
  readonly placeholder?: string;
  readonly onInput: (value: string) => void;
}

export function renderTextareaField(opts: TextareaFieldOptions): TemplateResult {
  const errId = opts.error ? `${opts.id}-err` : '';
  const hintId = opts.hint ? `${opts.id}-hint` : '';
  const describedBy = [errId, hintId].filter(Boolean).join(' ') || undefined;

  return html`
    <div class="field">
      <label class="field-label" for=${opts.id}>
        ${opts.label}${opts.required ? html`<span class="req-mark" aria-hidden="true">*</span>` : ''}
      </label>
      <textarea
        class="textarea"
        id=${opts.id}
        name=${opts.id}
        rows=${opts.rows ?? 3}
        .value=${opts.value}
        placeholder=${opts.placeholder ?? ''}
        ?required=${Boolean(opts.required)}
        aria-invalid=${opts.error ? 'true' : 'false'}
        aria-describedby=${describedBy ?? ''}
        @input=${(e: Event) => {
          const target = e.currentTarget as HTMLTextAreaElement;
          opts.onInput(target.value);
        }}
      ></textarea>
      ${opts.hint ? html`<span class="field-hint" id=${hintId}>${opts.hint}</span>` : ''}
      ${opts.error ? html`<span class="field-error" id=${errId}>${opts.error}</span>` : ''}
    </div>
  `;
}
