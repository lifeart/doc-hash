import { Component } from '@lifeart/gxt';

export class Input extends Component<{
  Args: {
    value: string | number;
  };
  Element: HTMLInputElement;
}> {
  <template>
    <input
      type='text'
      class='field'
      ...attributes
      value={{@value}}
    />
  </template>
}
