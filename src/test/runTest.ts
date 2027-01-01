import * as path from 'path';

import { run } from './suite/index';

const main = async (): Promise<void> => {
    try {
        await run();
    } catch (error) {
        console.error('Failed to run tests');
        console.error(error);
        process.exit(1);
    }
};

main();
