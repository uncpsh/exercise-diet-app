/**
 * 选食物 → 填吃了多少 → 变成一条食物条目。
 * 搜索（个人食物库 → 内置食材表）、扫码命中、拍营养成分表核对之后，都走这里的「填量」步骤。
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type LibraryExtra } from '../db';
import { searchFoods, type SearchResult } from '../domain/foodSearch';
import { itemFrom, nutrientsFor, nutritionFromLabel, type LabelReading } from '../domain/nutrition';
import { loadBuiltinFoods, type LabelResult } from '../lib/foodData';
import { newId } from '../lib/id';
import type { BuiltinFood } from '../schema/foods';
import type { FoodItem, FoodSource, Nutrition } from '../schema/userData';
import { Button, Field, NumberInput, Segmented } from '../ui/primitives';

export interface PickableFood {
  name: string;
  nutrition: Nutrition;
  servingLabel: string | null;
  servingGrams: number | null;
  /** 来自个人食物库时的 id */
  myFoodId?: string | null;
  extra?: LibraryExtra;
}

const BASIS_LABEL = { per100g: '每 100 g', per100ml: '每 100 ml', perServing: '每份' } as const;

export function nutritionLine(n: Nutrition): string {
  return `${BASIS_LABEL[n.basis]}：${n.kcal} kcal · 蛋白质 ${n.proteinG} g · 碳水 ${n.carbsG} g · 脂肪 ${n.fatG} g`;
}

// ---------------------------------------------------------------- 填量

export function FoodAmount({
  food,
  source,
  onAdd,
  onBack,
}: {
  food: PickableFood;
  source: FoodSource;
  onAdd: (item: FoodItem, extra: LibraryExtra | undefined) => void;
  onBack?: () => void;
}) {
  const perServingOnly = food.nutrition.basis === 'perServing' && !food.servingGrams;
  const canServing = !!food.servingLabel || food.nutrition.basis === 'perServing';
  const unit = food.nutrition.basis === 'per100ml' ? 'ml' : 'g';
  const [mode, setMode] = useState<'grams' | 'servings'>(perServingOnly ? 'servings' : 'grams');
  const [grams, setGrams] = useState(String(food.servingGrams ?? 100));
  const [servings, setServings] = useState('1');
  const amount = mode === 'grams' ? { grams: Number(grams) } : { servings: Number(servings) };
  const valid = mode === 'grams' ? Number(grams) > 0 : Number(servings) > 0;
  const preview = valid ? nutrientsFor(food.nutrition, amount, food.servingGrams) : null;

  return (
    <div className="space-y-4" data-testid="food-amount">
      <div>
        <h2 className="text-lg font-semibold text-ink">{food.name}</h2>
        <p className="text-sm text-slate-600">{nutritionLine(food.nutrition)}</p>
        {food.servingLabel && <p className="text-xs text-slate-500">常用份量：{food.servingLabel}{food.servingGrams ? `（${food.servingGrams} ${unit}）` : ''}</p>}
      </div>
      {canServing && !perServingOnly && (
        <Segmented
          label="按克数还是按份"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'grams', label: `按${unit === 'ml' ? '毫升' : '克数'}` },
            { value: 'servings', label: '按份' },
          ]}
        />
      )}
      {mode === 'grams' ? (
        <Field label={`吃了多少（${unit}）`}>
          <NumberInput label={`吃了多少${unit === 'ml' ? '毫升' : '克'}`} value={grams} onChange={setGrams} unit={unit} />
        </Field>
      ) : (
        <Field label={`吃了几份（每份：${food.servingLabel ?? '1 份'}）`}>
          <NumberInput label="吃了几份" value={servings} onChange={setServings} unit="份" />
        </Field>
      )}
      {preview && (
        <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700" data-testid="amount-preview">
          ≈ <span className="font-semibold text-ink">{preview.kcal} kcal</span> · 蛋白质 {preview.proteinG} g · 碳水 {preview.carbsG} g · 脂肪 {preview.fatG} g
        </p>
      )}
      <Button
        variant="primary"
        size="lg"
        block
        disabled={!valid}
        onClick={() => onAdd(itemFrom(food, amount, source, { id: newId(), myFoodId: food.myFoodId ?? null }), food.extra)}
      >
        加入这一餐
      </Button>
      {onBack && (
        <Button block variant="ghost" onClick={onBack}>
          返回
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 搜索

export function toPickable(r: SearchResult): PickableFood {
  if (r.kind === 'mine') {
    return { name: r.name, nutrition: r.nutrition, servingLabel: r.servingLabel, servingGrams: r.servingGrams, myFoodId: r.food.id, extra: { nutrition: r.nutrition } };
  }
  return {
    name: r.name,
    nutrition: r.nutrition,
    servingLabel: r.servingLabel,
    servingGrams: r.servingGrams,
    extra: { nutrition: r.nutrition, serving: r.servingLabel ? { label: r.servingLabel, grams: r.servingGrams } : null, builtinId: (r.food as BuiltinFood).id },
  };
}

export function FoodSearch({
  onPick,
  onAiEstimate,
  onManual,
  autoFocus = true,
}: {
  onPick: (food: PickableFood) => void;
  /** 搜不到时「用 AI 估算这个」；没配置 AI 时不传 */
  onAiEstimate?: (query: string) => void;
  onManual?: (query: string) => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [builtin, setBuiltin] = useState<BuiltinFood[] | null>(null);
  const myFoods = useLiveQuery(() => db.myFoods.toArray(), []);
  useEffect(() => {
    let alive = true;
    void loadBuiltinFoods().then((f) => alive && setBuiltin(f));
    return () => {
      alive = false;
    };
  }, []);
  const results = useMemo(() => (builtin && myFoods ? searchFoods(query, myFoods, builtin) : []), [query, builtin, myFoods]);
  const q = query.trim();

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="搜索食物，如 鸡胸 / jx"
        aria-label="搜索食物"
        autoFocus={autoFocus}
        enterKeyHint="search"
        className="min-h-12 w-full rounded-xl bg-white px-4 text-base ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
      />
      {!q && <p className="text-sm text-slate-500">支持中文名、别名和拼音首字母。你常吃的排在前面。</p>}
      <ul className="space-y-2">
        {results.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              data-testid="food-result"
              onClick={() => onPick(toPickable(r))}
              className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">
                  {r.name}
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-normal ${r.kind === 'mine' ? 'bg-accent-soft text-accent' : 'bg-slate-100 text-slate-600'}`}>
                    {r.kind === 'mine' ? '我常吃' : '常用食材'}
                  </span>
                </span>
                <span className="block text-xs text-slate-500 tabular-nums">{nutritionLine(r.nutrition)}</span>
                {r.hint && <span className="block truncate text-xs text-slate-400">{r.hint}</span>}
              </span>
              <span className="text-slate-400">›</span>
            </button>
          </li>
        ))}
      </ul>
      {q && builtin && myFoods && results.length === 0 && (
        <div className="space-y-2 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
          <p>没找到「{q}」。</p>
          {onAiEstimate && (
            <Button block onClick={() => onAiEstimate(q)}>
              用 AI 估算「{q}」
            </Button>
          )}
          {onManual && (
            <Button block variant="ghost" onClick={() => onManual(q)}>
              手动填写
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 营养成分表核对

export function LabelForm({
  initial,
  note,
  onConfirm,
  onBack,
}: {
  initial: LabelResult;
  note: string;
  onConfirm: (food: PickableFood) => void;
  onBack: () => void;
}) {
  const [name, setName] = useState(initial.productName);
  const [basis, setBasis] = useState(initial.basis);
  const [serving, setServing] = useState(initial.servingSize ? String(initial.servingSize) : '');
  const [liquid, setLiquid] = useState(initial.liquid);
  const [energy, setEnergy] = useState(String(initial.energy.value));
  const [unit, setUnit] = useState(initial.energy.unit);
  const [protein, setProtein] = useState(String(initial.proteinG));
  const [carbs, setCarbs] = useState(String(initial.carbsG));
  const [fat, setFat] = useState(String(initial.fatG));
  const servingNum = Number(serving) > 0 ? Number(serving) : null;
  const reading: LabelReading = { basis, servingSize: servingNum, energy: { value: Number(energy) || 0, unit }, proteinG: Number(protein) || 0, carbsG: Number(carbs) || 0, fatG: Number(fat) || 0 };
  const nutrition = nutritionFromLabel(reading, liquid);
  const u = liquid ? 'ml' : 'g';
  const valid = name.trim().length > 0 && Number(energy) >= 0 && energy !== '';

  return (
    <div className="space-y-4" data-testid="label-form">
      <p className="rounded-xl bg-accent-soft/60 p-3 text-sm text-ink">请对照包装核对读出来的数值。{note}</p>
      <Field label="商品名">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="商品名" placeholder="比如 某品牌燕麦饮" className="min-h-11 w-full rounded-xl bg-white px-3 ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent" />
      </Field>
      <Field label="表头写的是">
        <Segmented
          label="营养成分表基准"
          value={basis}
          onChange={(v) => {
            setBasis(v);
            if (v === 'per100ml') setLiquid(true);
            if (v === 'per100g') setLiquid(false);
          }}
          options={[
            { value: 'per100g', label: '每100克' },
            { value: 'per100ml', label: '每100毫升' },
            { value: 'perServing', label: '每份' },
          ]}
        />
      </Field>
      {basis === 'perServing' && (
        <Field label="每份多少" hint="表上写了「每份 30 克」之类就填上，才能换算成每 100">
          <div className="flex gap-2">
            <NumberInput label="每份多少" value={serving} onChange={setServing} unit={u} className="flex-1" />
            <Segmented
              label="每份单位"
              value={liquid ? 'ml' : 'g'}
              onChange={(v) => setLiquid(v === 'ml')}
              options={[
                { value: 'g', label: '克' },
                { value: 'ml', label: '毫升' },
              ]}
            />
          </div>
        </Field>
      )}
      <Field label="能量">
        <div className="flex gap-2">
          <NumberInput label="能量数值" value={energy} onChange={setEnergy} className="flex-1" />
          <Segmented
            label="能量单位"
            value={unit}
            onChange={setUnit}
            options={[
              { value: 'kJ', label: '千焦 kJ' },
              { value: 'kcal', label: '千卡 kcal' },
            ]}
          />
        </div>
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="蛋白质 g">
          <NumberInput label="蛋白质" value={protein} onChange={setProtein} />
        </Field>
        <Field label="碳水 g">
          <NumberInput label="碳水" value={carbs} onChange={setCarbs} />
        </Field>
        <Field label="脂肪 g">
          <NumberInput label="脂肪" value={fat} onChange={setFat} />
        </Field>
      </div>
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700" data-testid="label-converted">
        换算后 {nutritionLine(nutrition)}
      </p>
      <Button
        variant="primary"
        size="lg"
        block
        disabled={!valid}
        onClick={() =>
          onConfirm({
            name: name.trim(),
            nutrition,
            servingLabel: servingNum ? `1 份（${servingNum} ${u}）` : basis === 'perServing' ? '1 份' : null,
            servingGrams: servingNum,
            extra: { nutrition, serving: servingNum ? { label: `1 份（${servingNum} ${u}）`, grams: servingNum } : null },
          })
        }
      >
        数值没问题，填吃了多少
      </Button>
      <Button block variant="ghost" onClick={onBack}>
        返回
      </Button>
    </div>
  );
}
