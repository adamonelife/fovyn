import {describe,expect,it} from 'vitest';
import {rankFoods,usdaQuery} from '../api/nutrition-search.js';

const usda=(description,brandOwner)=>({fdcId:100,description,brandOwner,foodNutrients:[{nutrientId:1008,unitName:'kcal',value:110}]});
const off=(code,product_name,countries_tags)=>({code,product_name,countries_tags});

describe('Indonesia-first live nutrition search',()=>{
  it('translates exact generic queries for USDA but leaves mixed dishes and branded searches untouched',()=>{
    expect(usdaQuery(' NASI   PUTIH ')).toBe('white rice cooked');
    expect(usdaQuery('tahu')).toBe('tofu');
    expect(usdaQuery('Nasi goreng')).toBe('Nasi goreng');
    expect(usdaQuery('Ultra Milk')).toBe('Ultra Milk');
    expect(usdaQuery('constructor')).toBe('constructor');
  });
  it('promotes Indonesian-market matches while preserving source labels and missing values',()=>{
    const items=rankFoods('milk',[usda('Milk','American brand')],[off('4006381333931','Milk',''),off('5012345678900','Ultra Milk',['en:indonesia'])]);
    expect(items[0].name).toBe('Ultra Milk');
    expect(items[0].source).toBe('openfoodfacts');
    expect(items[0].macros.calories).toBeNull();
    expect(items.some(item=>item.source==='usda')).toBe(true);
  });
  it('returns generic USDA foods and global OFF fallback even without Indonesia tags',()=>{
    const items=rankFoods('milk',[usda('Milk','Foreign brand'),usda('Milk')],[off('4006381333931','Milk',['en:france'])]);
    expect(items[0].brand).toBeUndefined();
    expect(items).toHaveLength(3);
  });
});
