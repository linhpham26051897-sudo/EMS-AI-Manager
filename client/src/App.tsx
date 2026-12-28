import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { EmsDataProvider } from './context/EmsDataContext';
import { Layout } from './components/Layout';
import { AccessKeyGate } from './components/AccessKeyGate';
import { HomePage } from './pages/HomePage';
import { HieuSuatPage } from './pages/HieuSuatPage';
import { TongKetPage } from './pages/TongKetPage';
import { TimeOnlinePage } from './pages/TimeOnlinePage';
import { BxhDiemPage } from './pages/BxhDiemPage';
import { CaCuuPage } from './pages/CaCuuPage';
import { BangGacPage } from './pages/BangGacPage';
import { LichSuPage } from './pages/LichSuPage';
import { CaiDatPage } from './pages/CaiDatPage';
import { AdminPage } from './pages/AdminPage';
import { LichTrucBenhVienPage } from './pages/LichTrucBenhVienPage';
import { LichTrucQuanBarPage } from './pages/LichTrucQuanBarPage';
import { LichSuTrucPage } from './pages/LichSuTrucPage';

function MainAppRoutes() {
  const location = useLocation();
  const isHome = location.pathname === '/';

  return (
    <>
      {/* Keep HomePage mounted so uploaded video/frames, AI table, active scan, and Chat AI NEVER disappear when switching tabs */}
      <div className={isHome ? '' : 'hidden'}>
        <HomePage />
      </div>

      <Routes>
        <Route path="/" element={null} />

        <Route path="/hieu-suat" element={<HieuSuatPage />} />
        <Route path="/hiệu-suất" element={<Navigate to="/hieu-suat" replace />} />
        <Route path="/hiệu%20suất" element={<Navigate to="/hieu-suat" replace />} />

        <Route path="/tong-ket" element={<TongKetPage />} />
        <Route path="/tổng-kết" element={<Navigate to="/tong-ket" replace />} />
        <Route path="/tổng%20kết" element={<Navigate to="/tong-ket" replace />} />

        <Route path="/time-online" element={<TimeOnlinePage />} />
        <Route path="/onduty" element={<Navigate to="/time-online" replace />} />

        <Route path="/bxh-diem" element={<BxhDiemPage />} />

        <Route path="/ca-cuu" element={<CaCuuPage />} />
        <Route path="/ca-cứu" element={<Navigate to="/ca-cuu" replace />} />
        <Route path="/ca%20cứu" element={<Navigate to="/ca-cuu" replace />} />

        <Route path="/bang-gac" element={<BangGacPage />} />
        <Route path="/băng-gạc" element={<Navigate to="/bang-gac" replace />} />
        <Route path="/băng%20gạc" element={<Navigate to="/bang-gac" replace />} />

        <Route path="/lich-su" element={<LichSuPage />} />
        <Route path="/lịch-sử" element={<Navigate to="/lich-su" replace />} />
        <Route path="/lịch%20sử" element={<Navigate to="/lich-su" replace />} />

        <Route path="/lich-truc-benh-vien" element={<LichTrucBenhVienPage />} />
        <Route path="/lich-truc-quan-bar" element={<LichTrucQuanBarPage />} />
        <Route path="/lich-su-truc" element={<LichSuTrucPage />} />

        <Route path="/cai-dat" element={<CaiDatPage />} />
        <Route path="/cài-đặt" element={<Navigate to="/cai-dat" replace />} />
        <Route path="/cài%20đặt" element={<Navigate to="/cai-dat" replace />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <EmsDataProvider>
        <Routes>
          {/* Standalone private Admin Portal — NO regular user sidebar/header shown before login */}
          <Route path="/admin" element={<AdminPage />} />

          {/* Main EMS Web App protected by AccessKeyGate (Admin bypasses automatically!) */}
          <Route
            path="*"
            element={
              <AccessKeyGate>
                <Layout>
                  <MainAppRoutes />
                </Layout>
              </AccessKeyGate>
            }
          />
        </Routes>
      </EmsDataProvider>
    </BrowserRouter>
  );
}
