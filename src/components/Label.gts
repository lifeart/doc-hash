import { Component } from '@lifeart/gxt';

export class Label extends Component<{
  Args: {
    for?: string;
  };
  Element: HTMLLabelElement;
  Blocks: {
    default: [];
  };
}> {
  <template>
    <label
      class='mb-1 block text-sm font-medium text-slate-700'
      for={{@for}}
      ...attributes
    >{{yield}}
    </label>
  </template>
}
