import { enabledRecords } from '../config/rule-records.js';
import { CHECK_KINDS, canParse } from './check.js';

const COLUMNS = ['type', 'check', 'value', 'enabled'];

function validate({ type, check, value }, where) {
  if (!type) throw new Error(`${where}: empty type`);
  if (!CHECK_KINDS.includes(check)) throw new Error(`${where}: check must be ${CHECK_KINDS.join(', ')}`);
  if (check === 'parse' && !canParse(type)) throw new Error(`${where}: ${type} has no built-in parser`);
  if (check !== 'parse' && !value) throw new Error(`${where}: empty value`);
  if (check === 'pattern') {
    try {
      new RegExp(value, 'i');
    } catch (error) {
      throw new Error(`${where}: ${error.message}`);
    }
  }
}

export function parseTypeChecks(text, label = 'type-checks.csv') {
  return enabledRecords(text, COLUMNS, label).map(({ record, where }) => {
    validate(record, where);
    return { type: record.type, check: record.check, value: record.value };
  });
}
