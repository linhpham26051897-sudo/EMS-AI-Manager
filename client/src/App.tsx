import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { EmsDataProvider } from './context/EmsDataContext';
import { Layout } from './components/Layout';
import { AccessKeyGate } from './components/AccessKeyGate';
import { HomePage } from './pages/HomePage';
import { HieuSuatPage } from './pages/HieuSuatPage';
import { CaCuuPage } from './pages/CaCuuPage';
import { BangGacPage } from './pages/BangGacPage';
import { LichSuPage } from './pages/LichSuPage';
import { CaiDatPage } from './pages/CaiDatPage';
import { AdminPage } from './pages/AdminPage';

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
                  <Routes>
                    <Route path="/" element={<HomePage />} />

                    <Route path="/hieu-suat" element={<HieuSuatPage />} />
                    <Route path="/hiệu-suất" element={<Navigate to="/hieu-suat" replace />} />
                    <Route path="/hiệu%20suất" element={<Navigate to="/hieu-suat" replace />} />

                    <Route path="/ca-cuu" element={<CaCuuPage />} />
                    <Route path="/ca-cứu" element={<Navigate to="/ca-cuu" replace />} />
                    <Route path="/ca%20cứu" element={<Navigate to="/ca-cuu" replace />} />

                    <Route path="/bang-gac" element={<BangGacPage />} />
                    <Route path="/băng-gạc" element={<Navigate to="/bang-gac" replace />} />
                    <Route path="/băng%20gạc" element={<Navigate to="/bang-gac" replace />} />

                    <Route path="/lich-su" element={<LichSuPage />} />
                    <Route path="/lịch-sử" element={<Navigate to="/lich-su" replace />} />
                    <Route path="/lịch%20sử" element={<Navigate to="/lich-su" replace />} />

                    <Route path="/cai-dat" element={<CaiDatPage />} />
                    <Route path="/cài-đặt" element={<Navigate to="/cai-dat" replace />} />
                    <Route path="/cài%20đặt" element={<Navigate to="/cai-dat" replace />} />

                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Layout>
              </AccessKeyGate>
            }
          />
        </Routes>
      </EmsDataProvider>
    </BrowserRouter>
  );
}
