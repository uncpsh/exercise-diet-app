/** 查 USDA 条目（补充食材表时用）：npx tsx scripts/foods/search-usda.ts chicken breast roasted */
import { loadUsda } from './usda';

const words = process.argv.slice(2).map((w) => w.toLowerCase());
const foods = await loadUsda();
const hits = foods.filter((f) => words.every((w) => f.description.toLowerCase().includes(w))).sort((a, b) => a.description.length - b.description.length);
for (const f of hits.slice(0, 25)) console.log(`${f.fdcId}\t${f.kcal ?? '?'} kcal\t${f.description}`);
console.log(`共 ${hits.length} 条`);
