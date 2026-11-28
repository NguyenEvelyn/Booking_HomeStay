import React, { useEffect, useState } from 'react';
import { adminApi } from '../api/adminApi.js';
import { promptDialog, toast } from '../../../shared/feedback/feedback.js';
import './AdminBannersPage.css';

const local = value => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
// Keep datetime-local values in the browser's local timezone when editing.
const inputDate = value => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const now = () => inputDate(new Date());
const inDays = days => inputDate(new Date(Date.now() + days * 86400000));
const targetLabel = { Deal: 'Deal phút chót', Homestay: 'Homestay', Voucher: 'Voucher công khai', Search: 'Tìm theo tỉnh/thành' };
const placementLabel = { HomeHero: 'Trang chủ · khu vực nổi bật', HomeDeals: 'Trang chủ · khu vực deal' };
const statusLabel = { Pending: 'Chờ duyệt', Active: 'Đang bật', Inactive: 'Đã tắt', Rejected: 'Đã từ chối' };
const empty = () => ({ title: '', subtitle: '', imageUrl: '', placement: 'HomeHero', targetType: 'Homestay', targetId: '', targetQuery: '', startsAt: now(), endsAt: inDays(14), priority: 10, status: 'Active' });

// Campaign banners always link to a typed target; invalid targets are hidden automatically.
export default function AdminBannersPage({ currentUser }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty());
  const [busy, setBusy] = useState(false);
  const canEdit = currentUser?.role === 'Admin';

  const load = async () => {
    setLoading(true);
    try { setItems((await adminApi.banners()).items || []); }
    catch (error) { toast.error(error.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const change = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const open = item => {
    setEditing(item || {});
    setForm(item ? {
      ...item,
      subtitle: item.subtitle || '',
      targetId: item.targetId ?? '',
      targetQuery: item.targetQuery || '',
      startsAt: inputDate(item.startsAt),
      endsAt: inputDate(item.endsAt),
      status: item.status === 'Active' ? 'Active' : 'Inactive',
    } : empty());
  };
  const upload = async file => {
    if (!file) return;
    setBusy(true);
    try {
      change('imageUrl', (await adminApi.uploadBannerImage(file)).url);
      toast.success('Đã tải ảnh banner lên.');
    } catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  const save = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        ...form,
        targetId: form.targetType === 'Search' ? null : Number(form.targetId),
        targetQuery: form.targetType === 'Search' ? form.targetQuery : null,
        priority: Number(form.priority),
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
      };
      const result = editing?.id
        ? await adminApi.updateBanner(editing.id, payload)
        : await adminApi.createBanner(payload);
      toast.success(result.message);
      setEditing(null);
      await load();
    } catch (error) { toast.error(error.message); }
    finally { setBusy(false); }
  };
  const setStatus = async (item, status) => {
    let note = null;
    if (status === 'Rejected') {
      note = await promptDialog({ title: 'Từ chối đề xuất banner?', message: 'Lý do sẽ hiển thị cho quản trị viên khác.', placeholder: 'Ví dụ: ảnh không phù hợp', required: true });
      if (!note) return;
    }
    try {
      toast.success((await adminApi.setBannerStatus(item.id, { status, note })).message);
      await load();
    } catch (error) { toast.error(error.message); }
  };

  return (
    <section className="admin-card admin-banners">
      <div className="admin-section-head banner-page-head">
        <div><small>QUẢNG BÁ</small><h2>Banner trang chủ</h2><p>Quản lý nội dung, hình ảnh, vị trí hiển thị và liên kết đích của banner.</p></div>
        {canEdit && <button onClick={() => open(null)}>＋ Tạo banner</button>}
      </div>
      <div className="banner-help"><span aria-hidden="true">✦</span><p>Banner chỉ liên kết tới deal, homestay, voucher công khai hoặc trang tìm kiếm theo tỉnh. Banner tự ẩn khi liên kết không còn hợp lệ.</p></div>
      {loading ? <div className="admin-skeleton"><i /><i /></div> : items.length === 0 ? (
        <div className="admin-empty banner-empty"><b>▧</b><h3>Chưa có banner</h3><p>Tạo banner đầu tiên để giới thiệu ưu đãi trên trang chủ.</p>{canEdit && <button type="button" onClick={() => open(null)}>Tạo banner</button>}</div>
      ) : (
        <div className="admin-table-scroll banner-table-scroll"><table className="banner-table"><thead><tr><th>Banner</th><th>Liên kết</th><th>Thời gian</th><th>Ưu tiên</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>
          {items.map(item => (
            <tr key={item.id}>
              <td><div className="banner-row-preview"><img src={item.imageUrl} alt="" /><div><b>{item.title}</b><small>{item.subtitle || 'Không có mô tả'}</small><small>{placementLabel[item.placement] || item.placement}</small></div></div></td>
              <td><b>{targetLabel[item.targetType] || item.targetType}</b><small>{item.targetType === 'Search' ? item.targetQuery : `#${item.targetId}`}</small>{item.requestedByName && <small>Host đề xuất: {item.requestedByName}</small>}</td>
              <td><small>{local(item.startsAt)}</small><small>→ {local(item.endsAt)}</small></td>
              <td>{item.priority}</td>
              <td><span className={`admin-status ${item.status.toLowerCase()}`}>{statusLabel[item.status] || item.status}</span>{item.live && <small className="banner-live-label">Đang hiển thị</small>}{item.reviewNote && <small>{item.reviewNote}</small>}</td>
              <td><div className="banner-actions">{canEdit && <>{item.status === 'Pending' && <><button className="admin-link" onClick={() => setStatus(item, 'Active')}>Duyệt</button><button className="admin-link danger" onClick={() => setStatus(item, 'Rejected')}>Từ chối</button></>}{item.status === 'Active' && <button className="admin-link" onClick={() => setStatus(item, 'Inactive')}>Tắt</button>}{item.status === 'Inactive' && <button className="admin-link" onClick={() => setStatus(item, 'Active')}>Bật</button>}<button className="admin-link" onClick={() => open(item)}>Sửa</button></>}</div></td>
            </tr>
          ))}
        </tbody></table></div>
      )}

      {editing && (
        <div className="admin-modal banner-modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setEditing(null)}>
          <section className="banner-dialog" role="dialog" aria-modal="true" aria-labelledby="banner-dialog-title">
            <form onSubmit={save}>
              <header className="banner-dialog-header"><div><small>QUẢNG BÁ TRIPIO</small><h2 id="banner-dialog-title">{editing.id ? 'Cập nhật banner' : 'Tạo banner mới'}</h2><p>Hoàn thiện nội dung và xem trước trước khi lưu.</p></div><button type="button" aria-label="Đóng" onClick={() => setEditing(null)}>×</button></header>
              <div className="banner-dialog-content">
                <div className="banner-editor-fields">
                  <fieldset className="banner-form-group"><legend>1 · Nội dung</legend><div className="banner-form-grid"><label className="wide">Tiêu đề <span>Bắt buộc</span><input required minLength={3} maxLength={80} value={form.title} onChange={event => change('title', event.target.value)} placeholder="Ví dụ: Ưu đãi nghỉ dưỡng mùa hè" /></label><label className="wide">Mô tả ngắn <span>Tùy chọn</span><textarea maxLength={160} rows={3} value={form.subtitle} onChange={event => change('subtitle', event.target.value)} placeholder="Nêu nhanh lợi ích để khách muốn khám phá" /><small>{form.subtitle.length}/160 ký tự</small></label></div></fieldset>
                  <fieldset className="banner-form-group"><legend>2 · Hình ảnh</legend><label className="banner-upload">Ảnh banner <span>JPG, PNG hoặc WEBP · tối đa 8 MB</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => upload(event.target.files?.[0])} /><small>Ảnh ngang, rõ chủ thể và không chứa quá nhiều chữ sẽ hiển thị tốt hơn.</small></label>{form.imageUrl && <img className="banner-upload-preview" src={form.imageUrl} alt="Ảnh banner đã tải lên" />}</fieldset>
                  <fieldset className="banner-form-group"><legend>3 · Vị trí và liên kết</legend><div className="banner-form-grid"><label>Vị trí hiển thị<select value={form.placement} onChange={event => change('placement', event.target.value)}>{Object.entries(placementLabel).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label>Liên kết tới<select value={form.targetType} onChange={event => change('targetType', event.target.value)}>{Object.entries(targetLabel).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>{form.targetType === 'Search' ? <label className="wide">Tỉnh/thành<input required maxLength={100} value={form.targetQuery} onChange={event => change('targetQuery', event.target.value)} placeholder="Ví dụ: Kiên Giang" /></label> : <label className="wide">ID {targetLabel[form.targetType]?.toLowerCase()}<input required type="number" min="1" value={form.targetId} onChange={event => change('targetId', event.target.value)} placeholder="Nhập ID liên kết" /><small>Chọn loại liên kết và nhập ID của nội dung cần mở.</small></label>}</div></fieldset>
                  <fieldset className="banner-form-group"><legend>4 · Lịch chạy và trạng thái</legend><div className="banner-form-grid"><label>Ngày bắt đầu<input required type="datetime-local" value={form.startsAt} onChange={event => change('startsAt', event.target.value)} /></label><label>Ngày kết thúc <span>Tối đa 90 ngày</span><input required type="datetime-local" value={form.endsAt} onChange={event => change('endsAt', event.target.value)} /></label><label>Độ ưu tiên<input type="number" min="0" max="100" value={form.priority} onChange={event => change('priority', event.target.value)} /><small>Số cao hơn được ưu tiên hiển thị trước.</small></label><label>Trạng thái<select value={form.status} onChange={event => change('status', event.target.value)}><option value="Active">Bật</option><option value="Inactive">Tắt</option></select></label></div></fieldset>
                </div>
                <aside className="banner-preview-panel"><div className="banner-preview-label"><span>✦</span><div><b>Xem trước</b><small>{placementLabel[form.placement]}</small></div></div><article className="banner-preview-card">{form.imageUrl ? <img src={form.imageUrl} alt="" /> : <div className="banner-preview-placeholder"><span>▧</span><small>Ảnh banner sẽ hiển thị tại đây</small></div>}<div><small>ƯU ĐÃI TRIPIO</small><h3>{form.title || 'Tiêu đề banner'}</h3><p>{form.subtitle || 'Mô tả ngắn sẽ xuất hiện tại đây.'}</p><span className="banner-preview-cta">Khám phá ưu đãi <b>→</b></span></div></article><p className="banner-preview-footnote">Bản xem trước mang tính tham khảo. Kích thước thực tế có thể thay đổi theo thiết bị.</p></aside>
              </div>
              <footer className="banner-dialog-footer"><button type="button" className="secondary" onClick={() => setEditing(null)}>Hủy</button><button type="submit" disabled={busy || !form.imageUrl}>{busy ? 'Đang xử lý…' : editing.id ? 'Lưu thay đổi' : 'Tạo banner'}</button></footer>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
