import { restoreFiles, saveFiles } from './files.ts';

const [task, folder = '', last] = process.argv.slice(2);
const filer = process.env.FILER_URL ?? 'http://seaweedfs:8888';
const files = task === 'save' ? await saveFiles(filer, folder, last) : await restoreFiles(filer, folder);
const megabytes = files.reduce((total, { bytes }) => total + bytes, 0) / 1024 / 1024;
console.log(`${files.length} photos and invoice files ${task === 'save' ? 'saved' : 'restored, each equal to its backup'} (${megabytes.toFixed(1)} MB)`);
