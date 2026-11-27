import React, { useEffect, useMemo, useState } from 'react';
import { adminApi } from '../api/adminApi.js';
import { toast } from '../../../shared/feedback/feedback.js';
import './AdminVouchersPage.css';

const empty = {
  code: '', name: '', description: '', discountType: 'Percentage', discountValue: 10,
  maximumDiscount: '', minimumBookingAmount: 0, validFrom: '', validUntil: '',
  usageLimit: '', usageLimitPerCustomer: 1, homestayId: '', fundedBy: 'Platform',
  isPublic: true, status: 'Active',
};
const money = value => `${new Intl.NumberFormat('vi-VN').format(Number(value) || 0)} đ`;
const local = value => value
  ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value))
  : '—';
// Keep datetime-local values in the browser's local timezone when editing.
const inputDate = value => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const discount = item => item.discountType === 'Percentage'
  ? `${item.discountValue}%${item.maximumDiscount ? ` · tối đa ${money(item.maximumDiscount)}` : ''}`
  : money(item.discountValue);
const funding = { Platform: 'Tripio chịu', Host: 'Host chịu' };
const bookingStatus = {
  Hold: 'Chờ thanh toán', Confirmed: 'Đã xác nhận', CheckedIn: 'Đang ở',
  CheckoutPendingPayment: 'Chờ quyết toán', CheckedOut: 'Hoàn thành', Cancelled: 'Đã hủy',
  NoShow: 'Không đến', Expired: 'Hết hạn', PaymentFailed: 'Thanh toán lỗi',
};

export default function AdminVouchersPage() {
  const [items, setItems] = useState([]);
  const [homestays, setHomestays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [visibilityFilter, setVisibilityFilter] = useState('all');
  const [homestaySearch, setHomestaySearch] = useState('');
  const [error, setError] = useState('');
  const [usages, setUsages] = useState(null);

  const load = async (filters = {}) => {
    setLoading(true);
    setError('');
    try {
      const result = await adminApi.vouchers({ search: filters.search ?? appliedSearch, status: filters.status ?? statusFilter });
      setItems(result.items || []);
    } catch (requestError) {
      setError(requestError.message || 'Không tải được danh sách voucher.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load({ search: '', status: '' }); }, []);

  const open = async item => {
    setEditing(item || {});
    setForm(item ? {
      ...item,
      validFrom: inputDate(item.validFrom),
      validUntil: inputDate(item.validUntil),
      maximumDiscount: item.maximumDiscount ?? '',
      usageLimit: item.usageLimit ?? '',
      homestayId: item.homestayId ?? '',
    } : { ...empty });
    setHomestaySearch('');
    try {
      const result = await adminApi.homestays({ page: 1, pageSize: 100, sort: 'name_asc' });
      setHomestays(result.items || []);
    } catch {
      setHomestays([]);
    }
  };
  const showUsages = async item => {
    try {
      const result = await adminApi.voucherUsages(item.id);
      setUsages({ voucher: item, items: result.items || [] });
    } catch (requestError) {
      toast.error(requestError.message);
    }
  };
  const change = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const locked = Boolean(editing?.pricingLocked);
  const payload = () => ({
    ...form,
    discountValue: Number(form.discountValue),
    maximumDiscount: form.discountType === 'Percentage' && form.maximumDiscount !== '' ? Number(form.maximumDiscount) : null,
    minimumBookingAmount: Number(form.minimumBookingAmount),
    usageLimit: form.usageLimit === '' ? null : Number(form.usageLimit),
    usageLimitPerCustomer: Number(form.usageLimitPerCustomer),
    homestayId: form.homestayId === '' ? null : Number(form.homestayId),
    isPublic: Boolean(form.isPublic),
    validFrom: locked ? editing.validFrom : new Date(form.validFrom).toISOString(),
    validUntil: new Date(form.validUntil).toISOString(),
  });
  const save = async event => {
    event.preventDefault();
    try {
      if (editing?.id) await adminApi.updateVoucher(editing.id, payload());
      else await adminApi.createVoucher(payload());
      toast.success(editing?.id ? 'Đã cập nhật voucher.' : 'Đã phát hành voucher.');
      setEditing(null);
      await load();
    } catch (requestError) {
      toast.error(requestError.message);
    }
  };
  const toggle = async item => {
    try {
      await adminApi.setVoucherStatus(item.id, item.status === 'Active' ? 'Inactive' : 'Active');
      await load();
    } catch (requestError) {
      toast.error(requestError.message);
    }
  };

  const visibleItems = useMemo(() => items.filter(item => {
    if (scopeFilter === 'system' && item.homestayId) return false;
    if (scopeFilter === 'homestay' && !item.homestayId) return false;
    if (visibilityFilter === 'public' && !item.isPublic) return false;
    if (visibilityFilter === 'private' && item.isPublic) return false;
    return true;
  }), [items, scopeFilter, visibilityFilter]);
  const activeCount = items.filter(item => item.status === 'Active').length;
  const expiringCount = items.filter(item => item.status === 'Active' && new Date(item.validUntil) <= new Date(Date.now() + 7 * 86400000)).length;
  const usedCount = items.reduce((sum, item) => sum + Number(item.usageCount || 0), 0);
  const selectedHomestay = homestays.find(item => String(item.id) === String(form.homestayId));
  const homestayValue = form.homestayId ? (selectedHomestay?.name || editing?.homestayName || `Homestay #${form.homestayId}`) : homestaySearch;

  return (
    <section className="admin-card admin-vouchers">
      <div className="admin-section-head voucher-page-head">
        <div>
          <small>PHÁT HÀNH BỞI ADMIN</small>
          <h2>Quản lý voucher</h2>
          <p>Quản lý ưu đãi, phạm vi áp dụng và hiệu quả sử dụng.</p>
        </div>
        <button onClick={() => open(null)}>＋ Tạo voucher</button>
      </div>

      <div className="voucher-summary" aria-label="Tổng quan voucher">
        <article><span>Voucher đang hoạt động</span><strong>{activeCount}</strong></article>
        <article><span>Sắp hết hạn trong 7 ngày</span><strong>{expiringCount}</strong></article>
        <article><span>Lượt dùng được ghi nhận</span><strong>{usedCount}</strong></article>
      </div>

      <form className="voucher-toolbar" onSubmit={event => { event.preventDefault(); setAppliedSearch(search); load({ search, status: statusFilter }); }}>
        <label className="voucher-search-field">
          <span>Tìm voucher</span>
          <div><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Nhập mã hoặc tên voucher" /><button type="submit">Tìm kiếm</button></div>
        </label>
        <label><span>Trạng thái</span><select value={statusFilter} onChange={event => { setStatusFilter(event.target.value); load({ search: appliedSearch, status: event.target.value }); }}><option value="">Tất cả</option><option value="Active">Đang hoạt động</option><option value="Inactive">Tạm ngưng</option></select></label>
        <label><span>Phạm vi</span><select value={scopeFilter} onChange={event => setScopeFilter(event.target.value)}><option value="all">Tất cả</option><option value="system">Toàn hệ thống</option><option value="homestay">Theo homestay</option></select></label>
        <label><span>Hiển thị</span><select value={visibilityFilter} onChange={event => setVisibilityFilter(event.target.value)}><option value="all">Tất cả</option><option value="public">Công khai</option><option value="private">Mã riêng</option></select></label>
      </form>
      <p className="voucher-guidance">Lượt dùng được ghi nhận khi booking hợp lệ; đơn hết hạn hoặc bị hủy sẽ được hoàn lượt.</p>

      {error && <div className="admin-error" role="alert">{error}<button type="button" onClick={() => load()}>Thử lại</button></div>}
      {loading ? <div className="admin-skeleton"><i /><i /><i /></div> : visibleItems.length === 0 ? (
        <div className="admin-empty voucher-empty"><b>◇</b><h3>Chưa có voucher phù hợp</h3><p>Thử đổi bộ lọc hoặc tạo voucher mới.</p><button type="button" onClick={() => open(null)}>Tạo voucher</button></div>
      ) : (
        <div className="admin-table-scroll voucher-table-scroll">
          <table className="voucher-table">
            <thead><tr><th>Voucher</th><th>Mức ưu đãi</th><th>Phạm vi</th><th>Thời hạn</th><th>Lượt dùng</th><th>Hiệu quả</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{visibleItems.map(item => (
              <tr key={item.id}>
                <td><div className="voucher-identity"><b>{item.code}</b><strong>{item.name}</strong><small>{funding[item.fundedBy] || item.fundedBy} · {item.isPublic ? 'Công khai' : 'Mã riêng'}</small></div></td>
                <td><b className="voucher-discount">{discount(item)}</b><small>Đơn tối thiểu {money(item.minimumBookingAmount)}</small></td>
                <td>{item.homestayName || 'Toàn hệ thống'}</td>
                <td><div className="voucher-validity"><small>Từ {local(item.validFrom)}</small><small>Đến {local(item.validUntil)}</small></div></td>
                <td><b>{item.usageCount}</b><small> / {item.usageLimit ?? 'Không giới hạn'}</small><small>{item.usageLimitPerCustomer} lượt / khách</small></td>
                <td><small>Đã giảm</small><b>{money(item.totalDiscount)}</b><small>Doanh thu {money(item.bookingRevenue)}</small></td>
                <td><span className={`admin-status ${item.status.toLowerCase()}`}>{item.status === 'Active' ? 'Hoạt động' : 'Tạm ngưng'}</span></td>
                <td><div className="voucher-actions"><button type="button" className="admin-link" onClick={() => open(item)}>Sửa</button><button type="button" className="admin-link" onClick={() => showUsages(item)}>Lịch sử</button><button type="button" className={`admin-link ${item.status === 'Active' ? 'voucher-pause' : 'voucher-enable'}`} onClick={() => toggle(item)}>{item.status === 'Active' ? 'Tạm ngưng' : 'Kích hoạt'}</button></div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {editing && (
        <div className="admin-modal voucher-modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setEditing(null)}>
          <section className="admin-voucher-dialog" role="dialog" aria-modal="true" aria-labelledby="voucher-form-title">
            <form onSubmit={save}>
              <header className="voucher-dialog-header"><div><small>VOUCHER ADMIN</small><h2 id="voucher-form-title">{editing.id ? 'Cập nhật voucher' : 'Phát hành voucher'}</h2><p>Thiết lập ưu đãi và điều kiện sử dụng.</p></div><button type="button" aria-label="Đóng" onClick={() => setEditing(null)}>×</button></header>
              {locked && <p className="admin-note">Voucher đã có đơn sử dụng. Các điều kiện giá và người chịu phí được khóa; bạn vẫn có thể gia hạn, đổi số lượt, ẩn/hiện hoặc tạm ngưng.</p>}
              <div className="voucher-form-body">
                <fieldset className="voucher-form-group"><legend>Thông tin voucher</legend><div className="voucher-form-grid"><label>Mã voucher<input required disabled={locked} value={form.code} onChange={event => change('code', event.target.value.toUpperCase())} placeholder="VD: TRIPIO2026" /></label><label>Tên chương trình<input required value={form.name} onChange={event => change('name', event.target.value)} placeholder="Ví dụ: Ưu đãi mùa hè" /></label><label className="wide">Mô tả<textarea value={form.description || ''} onChange={event => change('description', event.target.value)} placeholder="Mô tả ngắn về ưu đãi" /></label></div></fieldset>
                <fieldset className="voucher-form-group"><legend>Mức giảm và điều kiện</legend><div className="voucher-form-grid"><label>Loại ưu đãi<select disabled={locked} value={form.discountType} onChange={event => change('discountType', event.target.value)}><option value="Percentage">Giảm theo phần trăm</option><option value="FixedAmount">Giảm số tiền cố định</option></select></label><label>{form.discountType === 'Percentage' ? 'Phần trăm giảm' : 'Số tiền giảm'}<div className="voucher-input-suffix"><input required disabled={locked} type="number" min="1" max={form.discountType === 'Percentage' ? 100 : undefined} value={form.discountValue} onChange={event => change('discountValue', event.target.value)} /><span>{form.discountType === 'Percentage' ? '%' : 'đ'}</span></div></label>{form.discountType === 'Percentage' && <label>Giảm tối đa<input disabled={locked} type="number" min="0" value={form.maximumDiscount} onChange={event => change('maximumDiscount', event.target.value)} placeholder="Không giới hạn" /></label>}<label>Giá trị booking tối thiểu<input disabled={locked} type="number" min="0" value={form.minimumBookingAmount} onChange={event => change('minimumBookingAmount', event.target.value)} /></label></div></fieldset>
                <fieldset className="voucher-form-group"><legend>Thời hạn và lượt dùng</legend><div className="voucher-form-grid"><label>Bắt đầu<input required disabled={locked} type="datetime-local" value={form.validFrom} onChange={event => change('validFrom', event.target.value)} /></label><label>Kết thúc<input required type="datetime-local" value={form.validUntil} onChange={event => change('validUntil', event.target.value)} /></label><label>Tổng lượt dùng<input type="number" min="1" value={form.usageLimit} onChange={event => change('usageLimit', event.target.value)} placeholder="Không giới hạn" /></label><label>Lượt tối đa mỗi khách<input required type="number" min="1" value={form.usageLimitPerCustomer} onChange={event => change('usageLimitPerCustomer', event.target.value)} /></label></div></fieldset>
                <fieldset className="voucher-form-group"><legend>Phạm vi và hiển thị</legend><div className="voucher-form-grid"><label className="wide">Homestay áp dụng<small className="voucher-field-hint">Để trống nếu áp dụng toàn hệ thống.</small><input disabled={locked} list="voucher-homestay-options" value={homestayValue} onChange={event => {const value=event.target.value;setHomestaySearch(value);const match=homestays.find(item=>item.name.toLocaleLowerCase('vi')===value.trim().toLocaleLowerCase('vi'));change('homestayId',match?String(match.id):'');}} placeholder="Tìm homestay theo tên" /><datalist id="voucher-homestay-options">{homestays.map(item => <option key={item.id} value={item.name}>{item.province ? `· ${item.province}` : ''}</option>)}</datalist></label><label>Bên chịu chi phí<select disabled={locked} value={form.fundedBy} onChange={event => change('fundedBy', event.target.value)}><option value="Platform">Tripio chịu</option><option value="Host">Host chịu</option></select></label><label>Trạng thái<select value={form.status} onChange={event => change('status', event.target.value)}><option value="Active">Hoạt động</option><option value="Inactive">Tạm ngưng</option></select></label><label className="voucher-public-toggle wide"><input type="checkbox" checked={Boolean(form.isPublic)} onChange={event => change('isPublic', event.target.checked)} /><span><b>Hiển thị công khai</b><small>Voucher xuất hiện trên trang chủ và trang homestay. Tắt để dùng mã riêng.</small></span></label></div></fieldset>
              </div>
              <footer className="voucher-dialog-footer"><button type="button" className="secondary" onClick={() => setEditing(null)}>Hủy</button><button type="submit">{editing.id ? 'Lưu thay đổi' : 'Phát hành voucher'}</button></footer>
            </form>
          </section>
        </div>
      )}

      {usages && (
        <div className="admin-modal voucher-modal-backdrop" onMouseDown={event => event.target === event.currentTarget && setUsages(null)}>
          <section className="admin-voucher-dialog voucher-usage-dialog" role="dialog" aria-modal="true" aria-labelledby="voucher-usage-title">
            <header className="voucher-dialog-header"><div><small>LỊCH SỬ VOUCHER · {usages.voucher.code}</small><h2 id="voucher-usage-title">Đơn đã dùng voucher</h2><p>{usages.voucher.name} · {usages.items.length} lượt được ghi nhận</p></div><button type="button" aria-label="Đóng" onClick={() => setUsages(null)}>×</button></header>
            {usages.items.length === 0 ? <div className="admin-empty voucher-empty"><b>◇</b><h3>Chưa có đơn dùng voucher</h3><p>Lịch sử sẽ xuất hiện khi có booking sử dụng mã này.</p></div> : (
              <div className="admin-table-scroll voucher-usage-table"><table><thead><tr><th>Mã đơn</th><th>Khách</th><th>Tiền giảm</th><th>Trạng thái đơn</th><th>Lượt dùng</th><th>Thời gian</th></tr></thead><tbody>{usages.items.map(item => <tr key={item.id}><td><b>{item.bookingCode}</b></td><td>{item.customer || '—'}</td><td><b>{money(item.discountAmount)}</b><small>{funding[item.fundedBy] || item.fundedBy}</small></td><td>{bookingStatus[item.bookingStatus] || item.bookingStatus}</td><td><span className={`voucher-usage-count ${item.counted ? 'counted' : ''}`}>{item.counted ? 'Được tính' : 'Đã hoàn lượt'}</span></td><td>{local(item.usedAt)}</td></tr>)}</tbody></table></div>
            )}
            <footer className="voucher-dialog-footer"><button type="button" onClick={() => setUsages(null)}>Đóng</button></footer>
          </section>
        </div>
      )}
    </section>
  );
}
