import * as path from 'path';
import * as Mocha from 'mocha';
import { globSync } from 'glob';

import { installVscodeStub } from '../helpers/vscodeStub';

export const run = (): Promise<void> => {
    installVscodeStub();

    const mocha: Mocha = new Mocha({
        ui: 'tdd',
        color: true
    });

    const testsRoot: string = path.resolve(__dirname, '..');
    const files: Array<string> = globSync('**/*.test.js', {cwd: testsRoot});

    for (const file of files) {
        mocha.addFile(path.resolve(testsRoot, file));
    }

    return new Promise((resolve, reject) => {
        try {
            mocha.run((failures: number) => {
                if (failures > 0) {
                    reject(new Error(`${failures} tests failed.`));
                } else {
                    resolve();
                }
            });
        } catch (error) {
            reject(error);
        }
    });
};
