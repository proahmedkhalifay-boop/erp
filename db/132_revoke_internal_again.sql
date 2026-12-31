-- 132: 131 كان بياخد نص التعريف الأخير للدوال معاه، فرجّع صلاحية تنفيذ دالتين داخليتين لـ authenticated
-- (recalc_item_stock و item_price_for) بعد ما كان 102 سحبها. هنا بنسحبها تاني ومنكررهاش.
revoke execute on function public.recalc_item_stock(uuid) from public, anon, authenticated;
revoke execute on function public.item_price_for(uuid,uuid,uuid) from public, anon, authenticated;
