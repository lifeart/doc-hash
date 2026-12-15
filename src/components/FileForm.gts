import { Component, tracked } from '@lifeart/gxt';
import { t } from '@/utils/t';
import { Input } from '@/components/Input';
import { Label } from '@/components/Label';
import {
  collectDropped,
  fromFileList,
  takeDropped,
  type Dropped,
  type PickedFile,
} from '@/scan/collect';

export class FileForm extends Component<{
  Args: {
    onFileSelect: (files: PickedFile[]) => void;
  };
  Blocks: {
    default: [];
  };
}> {
  @tracked isDragOver = false;
  @tracked failedPaths: string[] = [];
  dragDepth = 0;
  get failedMessage() {
    return this.failedPaths.length
      ? `${t.files_not_read}: ${this.failedPaths.join(', ')}`
      : '';
  }
  get dropZoneText() {
    return this.isDragOver ? t.drop_zone_active : t.drop_zone;
  }
  onFileChange = (e: Event) => {
    const target = e.target as HTMLInputElement;
    const files = target.files;
    if (!files) {
      return;
    }
    this.failedPaths = [];
    this.args.onFileSelect(fromFileList(files));
    // чтобы повторный выбор той же папки снова вызвал change
    target.value = '';
  };
  get dropZoneClass() {
    return `mt-0 p-3 border-2 border-dashed rounded-md transition duration-300 ease-in-out ${
      this.isDragOver ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
    }`;
  }
  onDragEnter = (e: Event) => {
    e.preventDefault();
    this.dragDepth++;
    this.isDragOver = true;
  };
  onDragOver = (e: Event) => {
    e.preventDefault();
    const dt = (e as DragEvent).dataTransfer;
    if (dt) {
      dt.dropEffect = 'copy';
    }
  };
  onDragLeave = () => {
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) {
      this.isDragOver = false;
    }
  };
  onDrop = async (e: Event) => {
    e.preventDefault();
    this.dragDepth = 0;
    this.isDragOver = false;
    const dt = (e as DragEvent).dataTransfer;
    if (!dt) {
      return;
    }
    // Снять записи синхронно: после первого await DataTransfer уже пуст.
    const dropped: Dropped[] = dt.items
      ? takeDropped(dt.items)
      : Array.from(dt.files, (file) => ({ file }));
    const { files, failed } = await collectDropped(dropped);
    this.failedPaths = failed;
    if (files.length) {
      this.args.onFileSelect(files);
    }
  };
  <template>
    <div class='p-3'>
      <div
        class={{this.dropZoneClass}}
        {{on 'dragenter' this.onDragEnter}}
        {{on 'dragover' this.onDragOver}}
        {{on 'dragleave' this.onDragLeave}}
        {{on 'drop' this.onDrop}}
      >
        <p class='mb-3 text-center text-gray-600'>{{this.dropZoneText}}</p>
        <Label @for='file'>{{t.specify_files}}:</Label>
        <Input
          type='file'
          id='file'
          multiple={{true}}
          {{on 'change' this.onFileChange}}
          @value={{''}}
        />
        <div class='mt-3'>
          <Label @for='folder'>{{t.specify_folder}}:</Label>
          <Input
            type='file'
            id='folder'
            webkitdirectory='true'
            {{on 'change' this.onFileChange}}
            @value={{''}}
          />
        </div>
        {{#if this.failedMessage}}
          <p class='mt-3 text-red-600'>{{this.failedMessage}}</p>
        {{/if}}
      </div>
      <div class='mt-6 d-flex flex-column align-items-start'>
        <Label @for=''>{{t.checksum_calculation_algorithm}}:</Label>
        {{yield}}
      </div>
    </div>
  </template>
}
