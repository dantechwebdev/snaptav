import { createProductionApp } from './create.js';

const port = Number(process.env.PORT || 8787);
createProductionApp().listen(port, () => console.log(`SnaPTAV API listening on http://localhost:${port}`));
