import { Component, tracked, effect, renderComponent } from '@lifeart/gxt';

import { Algorithms } from './components/Algorithms';
import { RoleForm } from './components/RoleForm';
import { FileForm } from './components/FileForm';
import { DocumentForm } from './components/DocumentForm';
import { Print } from '@/components/Print';
import { Panel } from '@/components/Panel';
import { PackageCheck } from '@/components/PackageCheck';
import { PeopleDirectory } from '@/components/PeopleDirectory';
import type { Person } from '@/people/types';
import { loadPeople, savePeople } from '@/people/store';
import { createPerson } from '@/people/directory';
import { formatToday, parseUsers, splitFullName } from '@/people/signers';
import { isStorageAvailable } from '@/utils/storage';
import {
  AlgorithmType,
  parseAlgoSelection,
  parseHexCase,
  toggleAlgo,
  type User,
  type DocumentField,
} from '@/utils/constants';
import type { HexCase } from '@/utils/checksum';
import { currentTimeZone } from '@/utils/time-zone';
import { createAssuranceSheet } from '@/utils/document-creator';
import {
  onWriteError,
  read,
  removeLegacyKeys,
  write,
} from '@/utils/persisted';
import { ObjectUrlHolder } from '@/utils/object-url';
import { t } from '@/utils/t';
import {
  addPickedFiles,
  DocumentDTO,
  FileDTO,
  removeFile,
} from './utils/file-manager';
import { Progress } from './utils/progress';
import { getHashPool, isAbortError } from './workers/hash-pool';

type HashRun = { epoch: number; controller: AbortController; done: Promise<void> };

// Старые версии хранили DOCX как data URL в localStorage — убираем при старте.
removeLegacyKeys();
import type { PickedFile } from './scan/collect';

/** Выбор алгоритмов; старый формат `algo` (одно имя) переписывается в JSON-массив. */
function readSelectedAlgos(): AlgorithmType[] {
  const raw = read('algo', '');
  const selected = parseAlgoSelection(raw);
  const stored = JSON.stringify(selected);
  if (raw !== stored) write('algo', stored);
  return selected;
}

export default class App extends Component {
  epoch = 0;
  @tracked doc = new DocumentDTO();
  @tracked selectedAlgo: AlgorithmType[] = readSelectedAlgos();
  @tracked crc32Case: HexCase = parseHexCase(read('crc32Case', 'upper'));
  // Старые записи { role, lastName } читаются как есть; битые отбрасываются.
  @tracked
  users: User[] = parseUsers(
    read(
      'users',
      JSON.stringify([{ lastName: 'Иванов Иван Иванович', role: 'Эксперт' }]),
    ),
  );
  /** Справочник подписантов (IndexedDB, только это устройство). */
  @tracked people: Person[] = [];
  @tracked peopleWarning = '';
  // Пока справочник не прочитан, не пишем его: иначе пустой список затрёт сохранённый.
  peopleLoaded = false;
  peopleLoad = this.loadPeople();
  async loadPeople() {
    if (!isStorageAvailable()) {
      this.peopleWarning = t.people_storage_unavailable;
      this.peopleLoaded = true;
      return;
    }
    try {
      const stored = await loadPeople();
      // Правки, сделанные до окончания чтения, не теряем.
      const early = this.people.filter((p) => !stored.some((s) => s.id === p.id));
      this.people = [...stored, ...early];
      this.peopleLoaded = true;
      if (early.length) this.onPeopleChange(this.people);
    } catch (e) {
      console.error('doc-hash: справочник не прочитан', e);
      this.peopleWarning = t.people_storage_unavailable;
    } finally {
      this.peopleLoaded = true;
    }
  }
  onPeopleChange = (people: Person[]) => {
    this.people = people;
    if (!this.peopleLoaded || !isStorageAvailable()) return;
    savePeople(people).then(
      () => {
        this.peopleWarning = '';
      },
      (e) => {
        console.error('doc-hash: справочник не сохранён', e);
        this.peopleWarning = t.people_save_failed;
      },
    );
  };
  get today() {
    return formatToday(new Date(), currentTimeZone());
  }
  // Готовый DOCX держим в памяти как Blob и отдаём по blob:-ссылке.
  documentUrl = new ObjectUrlHolder();
  @tracked
  fileLink: string = '';
  @tracked
  storageWarning: string = '';
  unsubscribeWriteError = onWriteError(() => {
    this.storageWarning = t.storage_write_failed;
  });
  @tracked
  models: FileDTO[] = [];
  onDocumentFieldChange = (
    dto: FileDTO,
    field: DocumentField,
    value: string | number,
  ) => {
    // @ts-expect-error value is string | number
    dto[field] = value;
    write(field, value as string);
  };
  onToggleAlgo = (name: AlgorithmType) => {
    const next = toggleAlgo(this.selectedAlgo, name);
    if (next.join() === this.selectedAlgo.join()) return;
    this.epoch++;
    this.selectedAlgo = next;
    write('algo', next);
  };
  onCrc32CaseChange = (value: HexCase) => {
    this.crc32Case = value;
    write('crc32Case', value);
  };
  onRemoveUser = (user: User) => {
    this.users = this.users.filter((u) => u !== user);
    write('users', this.users);
  };
  onAddUser = (user: User) => {
    this.users = [...this.users, user];
    write('users', this.users);
  };
  onUpdateUser = (user: User, patch: Partial<User>) => {
    this.users = this.users.map((u) => (u === user ? { ...u, ...patch } : u));
    write('users', this.users);
  };
  /** Старая запись «роль + фамилия» → человек в справочнике, запись ссылается на него. */
  onSaveUserToDirectory = (user: User) => {
    const { lastName, initials } = splitFullName(user.lastName);
    if (!lastName) return;
    const person = createPerson({ lastName, initials, defaultRole: user.role });
    this.onPeopleChange([...this.people, person]);
    this.onUpdateUser(user, { personId: person.id, lastName: user.lastName.trim(), dateMode: user.dateMode ?? 'empty' });
  };
  onFileSelect = (files: PickedFile[]) => {
    this.models = addPickedFiles(files);
  };

  get isFormInvalid() {
    const hasDocuments = this.models.length;
    const hasUsers = this.users.length;
    const hasAlgo = this.selectedAlgo;
    const isInvalid =
      this.models.filter((model) => {
        const hasInvalidAlgo = hasAlgo.some((algo) => !model.hash[algo]);
        return hasInvalidAlgo;
      }).length > 0;
    if (!hasDocuments) {
      console.log('No documents');
    } else if (!hasUsers) {
      console.log('No users');
    } else if (!hasAlgo) {
      console.log('No algo');
    } else if (isInvalid) {
      console.log('Invalid files');
    }

    return !hasDocuments || !hasUsers || !hasAlgo || isInvalid;
  }
  onRemoveFile = (model: FileDTO) => {
    this.models = removeFile(model);
  };
  setDocument = (blob: Blob | null) => {
    this.fileLink = this.documentUrl.set(blob);
  };
  onPrint = () => {
    // create new window and render Print component to it
    const win = window.open('', 'printwindow');
    if (!win) return;
    win.document.title = t.iul;
    renderComponent(
      new Print({
        selectedAlgo: this.selectedAlgo,
        crc32Case: this.crc32Case,
        files: this.models,
        doc: this.doc,
        users: this.users,
        people: this.people,
        today: this.today,
      }) as any,
      win.document.body,
    );
    // win.document.write(printLink);
    win.document.body.addEventListener('click', () => {
      win.print();
      win.close();
    });
    win.document.close();
    win.focus();
  };
  // Номер последнего запроса DOCX: ответ более старого запроса не затирает новый.
  documentRequest = 0;
  generateDocument = (epoch: number) => {
    const request = ++this.documentRequest;
    createAssuranceSheet({
      hashFunction: this.selectedAlgo,
      crc32Case: this.crc32Case,
      users: this.users,
      people: this.people,
      today: this.today,
      files: this.models,
      doc: this.doc,
    }).then((blob) => {
      if (request !== this.documentRequest) return;
      if (this.epoch !== epoch) {
        this.setDocument(null);
        return;
      }
      this.setDocument(blob);
    });
  };
  get docFileName() {
    const totalFileSize = this.models.reduce((acc, item) => {
      return acc + item.fileSize;
    }, 0);
    return `${t.iul}_${new Date()
      .toLocaleString('ru-RU', {
        timeZone: currentTimeZone(),
        dateStyle: 'short',
        timeStyle: 'short',
      })
      .replace(',', '_')}_${totalFileSize}b.docx`;
  }
  cleanup = (_: HTMLDivElement) => {
    return () => {
      this.effects.forEach((destructor) => {
        destructor();
      });
      this.unsubscribeWriteError();
      this.documentUrl.revoke();
    };
  };
  hashRuns = new Set<HashRun>();
  // Запуски с тем же epoch идут друг за другом; смена алгоритмов (новый epoch)
  // отменяет прежние запуски, и воркеры останавливаются сразу.
  calcFileHashes(models: FileDTO[], algos: AlgorithmType[], epoch: number) {
    const previous = [...this.hashRuns];
    for (const run of previous) {
      if (run.epoch !== epoch) run.controller.abort();
    }
    const controller = new AbortController();
    const run: HashRun = {
      epoch,
      controller,
      done: (async () => {
        await Promise.all(previous.map((r) => r.done));
        if (controller.signal.aborted || this.epoch !== epoch) return;
        await this.hashModels(models, algos, epoch, controller.signal);
      })()
        .catch((e) => console.error(e))
        .finally(() => {
          this.hashRuns.delete(run);
        }),
    };
    this.hashRuns.add(run);
    return run.done;
  }
  async hashModels(
    models: FileDTO[],
    algos: AlgorithmType[],
    epoch: number,
    signal: AbortSignal,
  ) {
    const jobs = models
      .map((model) => ({
        model,
        file: model.file,
        missing: algos.filter((algo) => !model.hash[algo]),
      }))
      .filter((job) => job.file && job.missing.length);
    if (!jobs.length) return;

    // Один вызов на файл со всеми недостающими алгоритмами; прогресс — в байтах по набору.
    const totalBytes = jobs.reduce((acc, job) => acc + job.file!.size, 0);
    const progress = new Progress(
      () => this.epoch === epoch && !signal.aborted,
      totalBytes,
    );
    this.progress = progress;
    const pool = getHashPool();
    try {
      await Promise.all(
        jobs.map(async ({ model, file, missing }) => {
          let fileBytes = 0;
          try {
            const result = await pool.hash(
              file!,
              missing,
              (bytesDone) => {
                progress.done += bytesDone - fileBytes;
                fileBytes = bytesDone;
              },
              signal,
            );
            for (const algo of missing) {
              model.hash[algo] = result[algo] ?? '';
            }
            model.hash = { ...model.hash };
            model.hashError = undefined;
          } catch (e) {
            if (!isAbortError(e)) {
              console.error(`Failed to hash ${model.fileName}`, e);
              // Суммы остаются пустыми: следующий запуск (новый выбор файлов,
              // смена алгоритмов) посчитает файл снова.
              model.hashError = t.file_hash_failed;
            }
          }
        }),
      );
    } finally {
      if (this.progress === progress) {
        this.progress = null;
      }
    }
  }
  @tracked progress: null | Progress = null;
  effects = [
    effect(() => {
      const { isFormInvalid } = this;
      // Смена регистра CRC32 меняет только текст листа — пересобрать DOCX.
      void this.crc32Case;
      // Подписанты (даты, факсимиле) и справочник тоже меняют лист.
      void this.users;
      void this.people;
      Promise.resolve().then(() => {
        this.setDocument(null);
        if (!isFormInvalid) {
          this.generateDocument(this.epoch);
        }
      });
    }),
    effect(() => {
      const algo = this.selectedAlgo;
      const models = this.models;
      const epoch = this.epoch;
      Promise.resolve().then(() => {
        this.calcFileHashes(models, algo, epoch);
      });
    }),
  ];
  get progressWidth() {
    return `${this.progress?.percents ?? 100}%`;
  }
  <template>
    <div class='mx-auto max-w-7xl px-4 sm:px-6 lg:px-8' {{this.cleanup}}>
      <div class='mx-auto max-w-3xl'>
        <div class='pb-5'>
          <div class='py-3'>
            <h1
              class='text-center font-bold text-xl py-3 text-gray-100 drop-shadow'
            >{{t.title}}
            </h1></div>
          {{#if this.storageWarning}}
            <div
              role='alert'
              class='mb-4 rounded bg-yellow-50 px-3 py-2 text-sm text-yellow-900 shadow'
            >{{this.storageWarning}}</div>
          {{/if}}
          <Panel @title={{t.document}}>
            <DocumentForm
              @designation={{this.doc.designation}}
              @documentName={{this.doc.documentName}}
              @objectName={{this.doc.objectName}}
              @serialNumber={{this.doc.serialNumber}}
              @lastChangeNumber={{this.doc.lastChangeNumber}}
              @onChange={{fn this.onDocumentFieldChange this.doc}}
            />
          </Panel>

          <Panel @title={{t.files}} class='mt-4'>
            <FileForm @onFileSelect={{this.onFileSelect}}>
              <div class='flex'>
                <div class='flex-auto'>
                  <Algorithms
                    @selected={{this.selectedAlgo}}
                    @onToggle={{this.onToggleAlgo}}
                    @crc32Case={{this.crc32Case}}
                    @onCrc32CaseChange={{this.onCrc32CaseChange}}
                  />
                </div>
              </div>
            </FileForm>
          </Panel>

          {{#each this.models as |file|}}
            {{#if file.hashError}}
              <Panel
                class='mt-4'
                @title={{file.relativePath}}
                @onRemove={{fn this.onRemoveFile file}}
              >
                <p
                  role='alert'
                  class='mx-4 mb-1 rounded bg-red-50 px-3 py-2 text-sm text-red-800'
                >{{file.hashError}}</p>
              </Panel>
            {{else}}
              <Panel
                class='mt-4'
                @title={{file.relativePath}}
                @onRemove={{fn this.onRemoveFile file}}
              />
            {{/if}}
          {{/each}}

          <Panel @title={{t.package_check}} class='mt-4'>
            <PackageCheck @files={{this.models}} />
          </Panel>

          <Panel @title={{t.project_roles}} class='mt-4'>
            <RoleForm
              @users={{this.users}}
              @people={{this.people}}
              @onRemove={{this.onRemoveUser}}
              @onAdd={{this.onAddUser}}
              @onUpdate={{this.onUpdateUser}}
              @onSaveToDirectory={{this.onSaveUserToDirectory}}
            />
          </Panel>

          <Panel @title={{t.people_title}} class='mt-4' @isInnitiallyExpanded={{false}}>
            {{#if this.peopleWarning}}
              <p
                role='alert'
                class='mx-4 mb-2 rounded bg-yellow-50 px-3 py-2 text-sm text-yellow-900'
              >{{this.peopleWarning}}</p>
            {{/if}}
            <PeopleDirectory @people={{this.people}} @onChange={{this.onPeopleChange}} />
          </Panel>

          <Panel @title={{t.preview}} class='mt-4 pb-6'>
            <div shadowrootmode='open' style.font-size='12px'>
              <Print
                @files={{this.models}}
                @users={{this.users}}
                @people={{this.people}}
                @today={{this.today}}
                @doc={{this.doc}}
                @selectedAlgo={{this.selectedAlgo}}
                @crc32Case={{this.crc32Case}}
                @hidePrintButton={{true}}
              />
            </div>

          </Panel>

          <div class='mt-3 mb-3'>
            {{#if this.progress}}
              <div
                title={{t.hashing_files}}
                class='w-full bg-gray-200 cursor-progress rounded-full h-2.5 dark:bg-gray-700'
              >
                <div
                  class='bg-yellow-500 h-2.5 rounded-full'
                  style.width={{this.progressWidth}}
                ></div>
              </div>
              <div>
              </div>
            {{else}}
              <button
                class='rounded w-full bg-slate-950 px-2 py-2 uppercase text font-semibold text-white shadow hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600'
                class={{if this.isFormInvalid 'btn-danger' 'btn-success'}}
                type='button'
                target='_blank'
                rel='noreferrer'
                {{on 'click' this.onPrint}}
              >
                {{t.print}}
              </button>

              {{#if this.fileLink}}
                <a
                  href={{this.fileLink}}
                  class='rounded block text-center w-full uppercase bg-indigo-50 px-2 py-2 text font-semibold text-indigo-600 shadow hover:bg-indigo-100 mt-2'
                  download={{this.docFileName}}
                >
                  {{t.download_assurance_sheet}}
                </a>
              {{/if}}
            {{/if}}

          </div></div></div></div>
    <footer>
      <div class='text-center text-gray-100 text-shadow pb-2'>
        <p class='text-sm'>
          <a
            href='https://t.me/ilifeart'
            title={{t.footer_title}}
          >{{t.footer}}</a>
        </p>
      </div>
    </footer>
  </template>
}
