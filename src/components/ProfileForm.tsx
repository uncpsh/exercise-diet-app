/** 个人信息与目标（SPEC 5.1）：第一次打开饮食功能时填写，设置里可改 */
import { useState } from 'react';
import { updateSettings } from '../db';
import { GOAL_LABEL } from '../domain/diet';
import type { Profile } from '../schema/userData';
import { Button, Field, NumberInput, Segmented } from '../ui/primitives';

export function ProfileForm({ initial, onSaved, submitLabel = '保存' }: { initial: Profile | null; onSaved?: () => void; submitLabel?: string }) {
  const [sex, setSex] = useState<Profile['sex'] | null>(initial?.sex ?? null);
  const [age, setAge] = useState(initial ? String(initial.age) : '');
  const [height, setHeight] = useState(initial ? String(initial.heightCm) : '');
  const [weight, setWeight] = useState(initial ? String(initial.weightKg) : '');
  const [goal, setGoal] = useState<Profile['goal'] | null>(initial?.goal ?? null);
  const valid = sex && goal && Number(age) >= 10 && Number(age) <= 100 && Number(height) > 100 && Number(height) < 250 && Number(weight) > 30 && Number(weight) < 250;

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        await updateSettings({ profile: { sex: sex!, age: Math.round(Number(age)), heightCm: Number(height), weightKg: Number(weight), goal: goal! } });
        onSaved?.();
      }}
    >
      <Field label="性别">
        <Segmented
          label="性别"
          value={sex}
          onChange={setSex}
          options={[
            { value: 'male', label: '男' },
            { value: 'female', label: '女' },
          ]}
        />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="年龄">
          <NumberInput label="年龄" value={age} onChange={setAge} unit="岁" step="1" />
        </Field>
        <Field label="身高">
          <NumberInput label="身高" value={height} onChange={setHeight} unit="cm" />
        </Field>
        <Field label="体重">
          <NumberInput label="体重" value={weight} onChange={setWeight} unit="kg" />
        </Field>
      </div>
      <Field label="目标">
        <Segmented label="目标" value={goal} onChange={setGoal} options={(Object.keys(GOAL_LABEL) as Profile['goal'][]).map((g) => ({ value: g, label: GOAL_LABEL[g] }))} />
      </Field>
      <Button type="submit" variant="primary" size="lg" block disabled={!valid}>
        {submitLabel}
      </Button>
    </form>
  );
}
