import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { formatDateVn, getTodayDateStr, shiftDateStr } from '../utils/format';

export function DateSelector() {
  const { selectedDate, setSelectedDate, availableDates } = useEmsData();
  const today = getTodayDateStr();
  const isToday = selectedDate === today;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Main Date Picker Bar */}
      <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#F1F5FB] border border-[#DCE6F5]">
        <button
          type="button"
          onClick={() => setSelectedDate(shiftDateStr(selectedDate, -1))}
          className="w-8 h-8 rounded-xl bg-white hover:bg-[#EEF4FF] text-[#334155] hover:text-[#1D4ED8] border border-[#E2EAF5] flex items-center justify-center transition cursor-pointer"
          title="Ngày hôm trước"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border-2 border-[#2563EB] text-xs font-extrabold text-[#0F1B33] cursor-pointer">
          <CalendarDays className="w-4 h-4 text-[#2563EB]" />
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="bg-transparent outline-none font-extrabold text-[#0F1B33] cursor-pointer tabular-nums"
          />
        </label>

        <button
          type="button"
          onClick={() => setSelectedDate(shiftDateStr(selectedDate, 1))}
          className="w-8 h-8 rounded-xl bg-white hover:bg-[#EEF4FF] text-[#334155] hover:text-[#1D4ED8] border border-[#E2EAF5] flex items-center justify-center transition cursor-pointer"
          title="Ngày hôm sau"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        {!isToday && (
          <button
            type="button"
            onClick={() => setSelectedDate(today)}
            className="px-2.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold transition cursor-pointer"
          >
            Hôm nay
          </button>
        )}
      </div>

      {/* Quick Pills for Recent Saved Dates */}
      {availableDates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {availableDates.slice(0, 5).map((item) => {
            const active = item.date === selectedDate;
            return (
              <button
                key={item.date}
                type="button"
                onClick={() => setSelectedDate(item.date)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer tabular-nums ${
                  active
                    ? 'bg-[#EEF4FF] border-[#2563EB] text-[#1D4ED8]'
                    : 'bg-white border-[#DCE6F5] text-[#475569] hover:border-[#2563EB]'
                }`}
              >
                {formatDateVn(item.date)}{' '}
                <span className="opacity-70">({item.staffCount})</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
