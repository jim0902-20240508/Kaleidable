import { StyleModule } from 'style-mod';

const BASE_CLASSES = ['cm-base-theme', 'cm-light-theme', 'cm-dark-theme'];
let created = 0;

StyleModule.newName = () => {
  created += 1;
  return BASE_CLASSES[created - 1] ?? `cm-style-${created - BASE_CLASSES.length}`;
};
