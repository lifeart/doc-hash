import { Component, tracked } from '@lifeart/gxt';

export class Panel extends Component<{
  Args: {
    title: string;
    onRemove?: () => void;
    isInnitiallyExpanded?: boolean;
  };
  Element: HTMLDivElement;
  Blocks: {
    default: [];
  };
}> {
  get canRemove() {
    return typeof this.args.onRemove === 'function';
  }
  @tracked isExpanded = this.args.isInnitiallyExpanded ?? true;
  onToggle = () => {
    this.isExpanded = !this.isExpanded;
  };
  <template>
    <section class='rounded-md border border-slate-200 bg-white shadow-sm' ...attributes>
      <h2 class='flex items-center justify-between px-5 py-3 text-base font-semibold text-slate-900'>
        <span class='cursor-pointer truncate' {{on 'click' this.onToggle}}>{{@title}}</span>
        {{#if this.canRemove}}
          <button
            class='ml-2 rounded px-2 text-lg leading-none text-slate-500 hover:bg-red-50 hover:text-red-700'
            type='button'
            {{on 'click' @onRemove}}
          >×</button>
        {{/if}}
      </h2>
      {{#if (has-block 'default')}}
        {{#if this.isExpanded}}
          <div class='px-5 pb-5'>
            {{yield}}
          </div>
        {{/if}}
      {{/if}}
    </section>
  </template>
}
