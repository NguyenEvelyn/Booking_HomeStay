import React, { useEffect, useRef, useState } from 'react';

import AuthForm from '../features/auth/components/AuthForm.jsx';
import { authApi } from '../features/auth/api/authApi.js';
import { takeExternalCallback } from '../features/auth/api/externalAuth.js';

import HomePage from '../features/home/HomePage.jsx';
import CustomerHomestaysPage from '../features/homestays/pages/CustomerHomestaysPage.jsx';
import HomestayDetailPage from '../features/homestays/pages/HomestayDetailPage.jsx';
import HostDashboardPage from '../features/homestays/pages/HostDashboardPage.jsx';
import MyBookingsPage from '../features/bookings/pages/MyBookingsPage.jsx';
import AdminDashboardPage from '../features/admin/pages/AdminDashboardPage.jsx';
import HostListingWizard from '../features/homestays/pages/HostListingWizard.jsx';
import CustomerProfilePage from '../features/profile/pages/CustomerProfilePage.jsx';

import DevelopmentDialog from '../shared/components/DevelopmentDialog.jsx';
import ErrorPage from '../shared/components/ErrorPage.jsx';
import { notificationDestination } from '../shared/utils/notificationLink.js';
import NewsListPage from '../features/news/pages/NewsListPage.jsx';
import NewsDetailPage from '../features/news/pages/NewsDetailPage.jsx';
import '../shared/styles/responsive-audit.css';

export default function App() {
  const [user, setUser] = useState(null);

  /*
   * Các mode xác thực:
   * login           = đăng nhập
   * register        = đăng ký
   * verify          = xác minh OTP đăng ký
   * forgot          = gửi OTP quên mật khẩu
   * reset           = đặt lại mật khẩu với OTP
   * change-password = đổi mật khẩu khi đã đăng nhập
   */
  const [mode, setMode] = useState('login');
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [developingFeature, setDevelopingFeature] = useState('');
  const [showHome, setShowHome] = useState(true);
  const [pendingEmail, setPendingEmail] = useState('');
  const [externalProof, setExternalProof] = useState(null);
  const loadedSession = useRef(false);

  /*
   * Điều hướng trang nội bộ:
   * 'home'     = Trang chủ Figma
   * 'catalog'  = Danh sách khám phá homestay
   * 'detail'   = Chi tiết homestay & đặt phòng
   * 'bookings' = Đơn đặt phòng của tôi
   * 'host'     = Bảng điều khiển Host
   * 'admin'    = Bảng quản trị Admin
   */
  const [view, setView] = useState(() => new URLSearchParams(window.location.search).get('news') ? 'news-detail' : 'home');
  const [selectedHomestayId, setSelectedHomestayId] = useState(null);
  const [homestaySearch, setHomestaySearch] = useState(null);
  const [paymentResult, setPaymentResult] = useState(null);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [newsSlug, setNewsSlug] = useState(() => new URLSearchParams(window.location.search).get('news'));
  // Tab to open when a notification sends the user to the host/admin dashboard (a new object re-triggers it).
  const [hostTarget, setHostTarget] = useState(null);
  const [adminTarget, setAdminTarget] = useState(null);

  // Keep native form validation localized and in place without clearing any
  // controlled field values when the browser blocks an invalid submission.
  useEffect(() => {
    const localizedFields = new WeakSet();
    const getLabel = (field) => {
      const label = field.labels?.[0]?.textContent?.replace(/\s+/g, ' ').trim();
      return label || field.getAttribute('aria-label') || field.placeholder || 'thông tin này';
    };
    const onInvalid = (event) => {
      const field = event.target;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return;
      if (field.validity.customError) return;

      const label = getLabel(field);
      const validity = field.validity;
      let message = '';
      if (validity.valueMissing) {
        message = field instanceof HTMLSelectElement ? `Vui lòng chọn ${label}.` : `Vui lòng nhập ${label}.`;
      } else if (validity.typeMismatch && field.type === 'email') {
        message = 'Vui lòng nhập địa chỉ email hợp lệ.';
      } else if (validity.typeMismatch && field.type === 'url') {
        message = 'Vui lòng nhập đường dẫn hợp lệ.';
      } else if (validity.patternMismatch && /phone|tel|điện thoại/i.test(`${field.name} ${label}`)) {
        message = 'Số điện thoại chưa đúng định dạng.';
      } else if (validity.patternMismatch) {
        message = `${label} chưa đúng định dạng.`;
      } else if (validity.tooShort) {
        message = `${label} cần có ít nhất ${field.minLength} ký tự.`;
      } else if (validity.tooLong) {
        message = `${label} chỉ được tối đa ${field.maxLength} ký tự.`;
      } else if (validity.rangeUnderflow) {
        message = `${label} phải từ ${field.min} trở lên.`;
      } else if (validity.rangeOverflow) {
        message = `${label} không được lớn hơn ${field.max}.`;
      } else if (validity.stepMismatch) {
        message = `${label} chưa đúng bước giá trị.`;
      }

      if (message) {
        field.setCustomValidity(message);
        localizedFields.add(field);
      }
    };
    const clearInvalid = (event) => {
      const field = event.target;
      if (localizedFields.has(field)) {
        field.setCustomValidity('');
        localizedFields.delete(field);
      }
    };

    document.addEventListener('invalid', onInvalid, true);
    document.addEventListener('input', clearInvalid, true);
    document.addEventListener('change', clearInvalid, true);
    return () => {
      document.removeEventListener('invalid', onInvalid, true);
      document.removeEventListener('input', clearInvalid, true);
      document.removeEventListener('change', clearInvalid, true);
    };
  }, []);

  /* =========================================================
     ERROR PAGE CHECK
     ========================================================= */
  const errorCode = Number(window.location.pathname.slice(1));
  const isErrorPage =
    [400, 401, 403, 404, 500].includes(errorCode) ||
    !['/', ''].includes(window.location.pathname);

  /* =========================================================
     CHECK USER & PAYMENT RESULT
     ========================================================= */
  useEffect(() => {
    if (loadedSession.current) return;
    loadedSession.current = true;
    const params = new URLSearchParams(window.location.search);
    const callback = takeExternalCallback();
    if (callback) {
      setShowHome(false);
      if (callback.status !== 'exchange' || !callback.grant || !callback.verifier) {
        setNotice({
          type: 'error',
          text: callback.status === 'unavailable'
            ? 'Phương thức đăng nhập này chưa được cấu hình.'
            : 'Không hoàn tất đăng nhập Google/Facebook. Vui lòng thử lại.',
        });
        return;
      }
      const proof = { grant: callback.grant, verifier: callback.verifier };
      setBusy(true);
      authApi.exchangeExternalLogin(proof)
        .then((result) => {
          if (result.requiresVerification) {
            setExternalProof(proof);
            setMode('social-verify');
          } else {
            completeExternalLogin(result.user);
          }
        })
        .catch((error) => setNotice({ type: 'error', text: error.message }))
        .finally(() => setBusy(false));
      return;
    }

    if (params.has('payment')) {
      const status = params.get('payment');
      setPaymentResult({
        success: status === 'success',
        code: params.get('bookingCode'),
        status,
      });
      window.history.replaceState({}, '', window.location.pathname);
    }

    authApi
      .me()
      .then(({ user: currentUser }) => {
        setUser(currentUser);
        if (currentUser.role === 'Host' && params.has('homestay')) {
          setView('host');
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!paymentResult) return undefined;

    const timeoutId = window.setTimeout(() => {
      setPaymentResult(null);
    }, 6000);

    return () => window.clearTimeout(timeoutId);
  }, [paymentResult]);

  useEffect(() => {
    const refreshCatalog = (event) => {
      if (!event || event.key === 'tripio-catalog-version') {
        setCatalogVersion((current) => current + 1);
      }
    };
    window.addEventListener('storage', refreshCatalog);
    window.addEventListener('focus', refreshCatalog);
    return () => {
      window.removeEventListener('storage', refreshCatalog);
      window.removeEventListener('focus', refreshCatalog);
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setView('home');
      setShowHome(false);
      setMode('login');
      setNotice({ type: 'error', text: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.' });
    };
    window.addEventListener('tripio:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('tripio:unauthorized', handleUnauthorized);
  }, []);

  const markCatalogChanged = () => {
    localStorage.setItem('tripio-catalog-version', String(Date.now()));
    setCatalogVersion((current) => current + 1);
  };

  /* =========================================================
     SWITCH LOGIN / REGISTER
     ========================================================= */
  const switchMode = () => {
    setExternalProof(null);
    setMode((current) => (current === 'login' ? 'register' : 'login'));
    setNotice(null);
    setDevelopingFeature('');
  };

  /* =========================================================
     GO TO FORGOT PASSWORD
     ========================================================= */
  const forgotPassword = () => {
    setMode('forgot');
    setNotice(null);
    setDevelopingFeature('');
    setPendingEmail('');
  };

  /* =========================================================
     SOCIAL LOGIN
     ========================================================= */
  const socialLogin = async (provider) => {
    setBusy(true);
    setNotice(null);

    try {
      await authApi.externalLogin(provider);
    } catch (error) {
      setBusy(false);
      setNotice({
        type: 'error',
        text: error?.message || 'Đăng nhập mạng xã hội không thành công.',
      });
    }
  };

  function completeExternalLogin(currentUser) {
    setUser(currentUser);
    setView(currentUser.role === 'Host' ? 'host' : ['Admin', 'Support'].includes(currentUser.role) ? 'admin' : 'home');
    setShowHome(true);
    setMode('login');
    setExternalProof(null);
    setNotice(null);
  }

  /* =========================================================
     SUBMIT AUTH FORM
     ========================================================= */
  const submit = async (form) => {
    setBusy(true);
    setNotice(null);

    try {
      if (mode === 'social-verify' && externalProof) {
        const result = await authApi.exchangeExternalLogin({ ...externalProof, otp: form.code });
        completeExternalLogin(result.user);
        return;
      }

      if (mode === 'verify') {
        const result = await authApi.verifyEmail({
          email: pendingEmail,
          code: form.code,
        });
        setMode('login');
        setNotice({
          type: 'success',
          text: result?.message || 'Xác minh tài khoản thành công. Vui lòng đăng nhập.',
        });
        return;
      }

      if (mode === 'forgot') {
        const result = await authApi.forgotPassword({
          email: form.email,
        });
        setPendingEmail(form.email);
        setMode('reset');
        setNotice({
          type: 'success',
          text: result?.message || 'Mã OTP đặt lại mật khẩu đã được gửi đến email.',
        });
        return;
      }

      if (mode === 'reset') {
        const result = await authApi.resetPassword({
          ...form,
          email: pendingEmail,
        });
        setMode('login');
        setNotice({
          type: 'success',
          text: result?.message || 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
        });
        return;
      }

      if (mode === 'change-password') {
        const result = await authApi.changePassword(form);
        setUser(null);
        setMode('login');
        setShowHome(false);
        setNotice({
          type: 'success',
          text: result?.message || 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại.',
        });
        return;
      }

      if (mode === 'login') {
        const result = await authApi.login(form);
        setUser(result.user);
        setView(result.user.role === 'Host' ? 'host' : ['Admin', 'Support'].includes(result.user.role) ? 'admin'
          : ['catalog', 'detail'].includes(view) ? view : 'home');
        setShowHome(true);
        setNotice({
          type: 'success',
          text: result?.message || 'Đăng nhập thành công.',
        });
        return;
      }

      if (mode === 'register') {
        const result = await authApi.register(form);
        setPendingEmail(form.email);
        setMode('verify');
        setNotice({
          type: 'success',
          text: `${result?.message || 'Đăng ký thành công.'}${
            result?.developmentOtp ? ` Mã kiểm thử: ${result.developmentOtp}` : ''
          }`,
        });
        return;
      }
    } catch (error) {
      if (mode === 'social-verify' && [403, 409, 410, 422].includes(error.status)) {
        setExternalProof(null);
        setMode('login');
      }
      setNotice({
        type: 'error',
        text: error?.message || 'Có lỗi xảy ra. Vui lòng thử lại.',
      });
    } finally {
      setBusy(false);
    }
  };

  /* =========================================================
     RESEND OTP
     ========================================================= */
  const resendVerification = async () => {
    if (!pendingEmail) {
      setNotice({
        type: 'error',
        text: 'Không tìm thấy email cần xác minh.',
      });
      return;
    }

    setBusy(true);
    setNotice(null);

    try {
      const result = await authApi.resendVerification({
        email: pendingEmail,
      });
      setNotice({
        type: 'success',
        text: `${result?.message || 'Đã gửi lại mã xác minh.'}${
          result?.developmentOtp ? ` Mã kiểm thử: ${result.developmentOtp}` : ''
        }`,
      });
    } catch (error) {
      setNotice({
        type: 'error',
        text: error?.message || 'Không thể gửi lại mã xác minh.',
      });
    } finally {
      setBusy(false);
    }
  };

  /* =========================================================
     LOGOUT
     ========================================================= */
  const logout = async () => {
    try {
      const result = await authApi.logout();
      setNotice({
        type: 'success',
        text: result?.message || 'Đăng xuất thành công.',
      });
    } catch {
      setNotice({
        type: 'success',
        text: 'Đã đăng xuất.',
      });
    } finally {
      setUser(null);
      setView('home');
    }
  };

  /* =========================================================
     NAVIGATION HELPERS
     ========================================================= */
  const goHome = () => {
    setExternalProof(null);
    window.history.pushState({}, '', '/');
    setView('home');
    setShowHome(true);
    setMode('login');
    setDevelopingFeature('');
  };

  const openCatalog = (searchCriteria = null) => {
    setHomestaySearch(searchCriteria);
    setView('catalog');
  };

  const openHomestay = (id, searchCriteria = null) => {
    setSelectedHomestayId(id);
    setHomestaySearch(searchCriteria);
    setView('detail');
  };

  const openNews = (slug = null) => {
    setNewsSlug(slug);
    setView(slug ? 'news-detail' : 'news');
    window.scrollTo(0, 0);
  };

  // Bell click: map the typed link to a view this user may open (see shared/utils/notificationLink.js).
  const openNotificationLink = (link) => {
    const target = notificationDestination(link);
    if (!target) return;
    if (target.view === 'host') {
      if (user?.role !== 'Host') { setView('home'); return; }
      setHostTarget({ tab: target.hostTab });
      setView('host');
    } else if (target.view === 'admin') {
      if (!['Admin', 'Support'].includes(user?.role)) return;
      const query = new URLSearchParams(window.location.search);
      query.set('adminTab', target.adminTab);
      window.history.pushState(null, '', `${window.location.pathname}?${query}`);
      setAdminTarget({ tab: target.adminTab });
      setView('admin');
    } else if (target.view === 'detail') openHomestay(target.homestayId);
    else if (target.view === 'news-detail') openNews(target.slug);
    else if (target.view === 'news') openNews();
    else setView(target.view);
  };

  // News list / article for any visitor; `extra` carries the account handlers of the current branch.
  const renderNews = (extra) => {
    const common = { onHome: () => setView('home'), onHomestays: () => openCatalog(), onDeveloping: showDeveloping, onOpenPost: openNews, onNewsList: () => openNews(), ...extra };
    return (
      <>
        {view === 'news-detail' && newsSlug ? <NewsDetailPage slug={newsSlug} {...common} /> : <NewsListPage {...common} />}
        {dialog}
      </>
    );
  };

  const showDeveloping = (feature) => {
    setDevelopingFeature(feature);
  };

  const dialog = (
    <>
      <DevelopmentDialog
        open={Boolean(developingFeature)}
        feature={developingFeature}
        onClose={() => setDevelopingFeature('')}
      />
      {paymentResult && (
        <div
          className={`payment-result-toast ${
            paymentResult.success ? 'success' : 'error'
          }`}
          role="status"
        >
          <button onClick={() => setPaymentResult(null)}>×</button>
          <strong>
            {paymentResult.success ? 'Thanh toán VNPay thành công!'
              : paymentResult.status === 'refund-pending' ? 'Đã nhận tiền, đơn không còn giữ phòng'
              : 'Thanh toán chưa thành công'}
          </strong>
          <span>
            {paymentResult.success ? `Đơn đặt phòng ${paymentResult.code || ''} đã được xác nhận.`
              : paymentResult.status === 'refund-pending'
                ? `Đơn ${paymentResult.code || ''} đã hết thời gian giữ phòng. Khoản tiền đang chờ xử lý hoàn lại; vui lòng liên hệ hỗ trợ.`
                : 'Giao dịch đã bị hủy, thất bại hoặc không hợp lệ.'}
          </span>
        </div>
      )}
    </>
  );

  /* =========================================================
     ERROR PAGE
     ========================================================= */
  if (isErrorPage) {
    return (
      <ErrorPage
        code={[400, 401, 403, 404, 500].includes(errorCode) ? errorCode : 404}
        onHome={goHome}
      />
    );
  }

  /* =========================================================
     CHANGE PASSWORD MODE (DÀNH CHO USER ĐANG ĐĂNG NHẬP)
     ========================================================= */
  if (mode === 'change-password') {
    return (
      <>
        <main className="auth-page">
          <section
            className="auth-shell"
            aria-label="Đổi mật khẩu tài khoản Tripio"
          >
            <AuthForm
              mode="change-password"
              onSubmit={submit}
              busy={busy}
              notice={notice}
              onGoHome={goHome}
              onDeveloping={showDeveloping}
              onSwitchMode={switchMode}
            />
          </section>
        </main>
        {dialog}
      </>
    );
  }

  /* =========================================================
     USER ĐÃ ĐĂNG NHẬP
     ========================================================= */
  if (user) {
    // Shortcuts of the shared account menu (AccountMenu), identical on the home page and every customer page.
    const accountLinks = {
      onHostPortal: () => setView('host'),
      onAdminPortal: () => setView('admin'),
      onRegisterHost: () => setView('register-host'),
      onNotificationLink: openNotificationLink,
      onNews: () => openNews(),
    };

    if (view === 'news' || view === 'news-detail') return renderNews({
      user, accountLinks,
      onBookings: () => setView('bookings'),
      onFavorites: () => setView('favorites'),
      onAccount: () => setView('profile'),
      onChangePassword: () => { setMode('change-password'); setNotice(null); },
      onLogout: logout,
    });

    if (['Admin', 'Support'].includes(user.role) && view === 'admin') {
      return (
        <>
          <AdminDashboardPage
            user={user}
            target={adminTarget}
            onNotificationLink={openNotificationLink}
            onLogout={logout}
            onChangePassword={() => {
              setMode('change-password');
              setNotice(null);
            }}
          />
          {dialog}
        </>
      );
    }

    if (user.role === 'Host' && view === 'host') {
      return (
        <>
          <HostDashboardPage
            user={user}
            target={hostTarget}
            onNotificationLink={openNotificationLink}
            onLogout={logout}
            onCustomerMode={() => setView('home')}
            onCatalogChanged={markCatalogChanged}
            onChangePassword={() => {
              setMode('change-password');
              setNotice(null);
            }}
            onDeveloping={showDeveloping}
          />
          {dialog}
        </>
      );
    }

    if (view === 'bookings') {
      return (
        <>
          <MyBookingsPage
            user={user}
            onHome={() => setView('home')}
            onHomestays={() => setView('catalog')}
            onOpenHomestay={openHomestay}
            onFavorites={() => setView('favorites')}
            onAccount={() => setView('profile')}
            onChangePassword={() => { setMode('change-password'); setNotice(null); }}
            onLogout={logout}
            accountLinks={accountLinks}
          />
          {dialog}
        </>
      );
    }

    if (view === 'register-host') {
      return (
        <>
          <HostListingWizard
            user={user}
            onBack={() => setView('home')}
            onSuccess={() => {
              markCatalogChanged();
              setView('home');
            }}
          />
          {dialog}
        </>
      );
    }

    if (view === 'profile') {
      return (
        <>
          <CustomerProfilePage
            user={user}
            onBack={() => setView('home')}
            onChangePassword={() => {
              setMode('change-password');
              setNotice(null);
            }}
            onVerification={(type) => showDeveloping(
              type === 'email'
                ? 'Xác thực lại địa chỉ email'
                : 'Xác thực số điện thoại qua SMS'
            )}
            onUserChanged={(profile) => setUser((current) => ({
              ...current,
              fullName: profile.fullName ?? current.fullName,
              phoneNumber: profile.phoneNumber ?? current.phoneNumber,
              avatarUrl: profile.avatarUrl ?? current.avatarUrl,
            }))}
          />
          {dialog}
        </>
      );
    }

    if (view === 'catalog') {
      return (
        <>
          <CustomerHomestaysPage
            refreshKey={catalogVersion}
            initialSearch={homestaySearch}
            user={user}
            onBack={() => setView('home')}
            onOpen={openHomestay}
            onBookings={() => setView('bookings')}
            onFavorites={() => setView('favorites')}
            onAccount={() => setView('profile')}
            onChangePassword={() => { setMode('change-password'); setNotice(null); }}
            onLogout={logout}
            accountLinks={accountLinks}
          />
          {dialog}
        </>
      );
    }

    if (view === 'favorites') {
      return (
        <>
          <CustomerHomestaysPage
            refreshKey={catalogVersion}
            user={user}
            favoritesOnly
            onBack={() => setView('home')}
            onOpen={openHomestay}
            onBookings={() => setView('bookings')}
            onFavorites={() => setView('favorites')}
            onAccount={() => setView('profile')}
            onChangePassword={() => { setMode('change-password'); setNotice(null); }}
            onLogout={logout}
            accountLinks={accountLinks}
          />
          {dialog}
        </>
      );
    }

    if (view === 'detail') {
      return (
        <>
          <HomestayDetailPage
            refreshKey={catalogVersion}
            id={selectedHomestayId}
            initialSearch={homestaySearch}
            onOpenHomestay={openHomestay}
            user={user}
            onHome={() => setView('home')}
            onBack={() => setView('catalog')}
            accountLinks={accountLinks}
            onBookings={() => setView('bookings')}
            onFavorites={() => setView('favorites')}
            onAccount={() => setView('profile')}
            onChangePassword={() => { setMode('change-password'); setNotice(null); }}
            onLogout={logout}
            onDeveloping={showDeveloping}
          />
          {dialog}
        </>
      );
    }

    /* Mặc định cho User đã đăng nhập: Trang chủ Figma */
    return (
      <>
        <HomePage
          refreshKey={catalogVersion}
          user={user}
          onLogout={logout}
          onChangePassword={() => {
            setMode('change-password');
            setNotice(null);
          }}
          onBrowseHomestays={openCatalog}
          onOpenHomestay={openHomestay}
          onBookings={() => setView('bookings')}
          onFavorites={() => setView('favorites')}
          onHostPortal={accountLinks.onHostPortal}
          onAdminPortal={accountLinks.onAdminPortal}
          onRegisterHomestay={accountLinks.onRegisterHost}
          onNotificationLink={openNotificationLink}
          onOpenNews={openNews}
          onProfile={() => setView('profile')}
          onDeveloping={showDeveloping}
        />

        {user.role === 'Host' && (
          <button
            className="return-host-portal"
            onClick={() => setView('host')}
          >
            ⌂ Về trang quản lý Host
          </button>
        )}

        {dialog}
      </>
    );
  }

  /* =========================================================
     KHÁCH CHƯA ĐĂNG NHẬP
     ========================================================= */
  if (showHome) {
    if (view === 'news' || view === 'news-detail') return renderNews({
      user: null,
      onFavorites: () => setView('favorites'),
      onAccount: () => { setShowHome(false); setMode('login'); },
    });

    if (view === 'catalog') {
      return (
        <>
          <CustomerHomestaysPage
            refreshKey={catalogVersion}
            initialSearch={homestaySearch}
            user={null}
            onBack={() => setView('home')}
            onOpen={openHomestay}
            onFavorites={() => setView('favorites')}
            onAccount={() => {
              setShowHome(false);
              setMode('login');
            }}
          />
          {dialog}
        </>
      );
    }

    if (view === 'favorites') {
      return (
        <>
          <CustomerHomestaysPage
            refreshKey={catalogVersion}
            user={null}
            favoritesOnly
            onBack={() => setView('home')}
            onOpen={openHomestay}
            onFavorites={() => setView('favorites')}
            onAccount={() => { setShowHome(false); setMode('login'); }}
          />
          {dialog}
        </>
      );
    }

    if (view === 'detail') {
      return (
        <>
          <HomestayDetailPage
            refreshKey={catalogVersion}
            id={selectedHomestayId}
            initialSearch={homestaySearch}
            onOpenHomestay={openHomestay}
            user={null}
            onHome={() => setView('home')}
            onBack={() => setView('catalog')}
            onAccount={() => {
              setShowHome(false);
              setMode('login');
            }}
            onFavorites={() => setView('favorites')}
            onDeveloping={showDeveloping}
          />
          {dialog}
        </>
      );
    }

    return (
      <>
        <HomePage
          refreshKey={catalogVersion}
          user={{ fullName: 'Khách' }}
          onLogout={() => {
            setShowHome(false);
            setMode('login');
          }}
          onBrowseHomestays={openCatalog}
          onOpenHomestay={openHomestay}
          onFavorites={() => setView('favorites')}
          onDeveloping={showDeveloping}
        />
        {dialog}
      </>
    );
  }

  /* =========================================================
     MÀN HÌNH ĐĂNG NHẬP / ĐĂNG KÝ FIGMA
     ========================================================= */
  return (
    <>
      <main className="auth-page">
        <section
          className="auth-shell"
          aria-label="Xác thực tài khoản Tripio"
        >
          <AuthForm
            mode={mode}
            onSubmit={submit}
            busy={busy}
            notice={notice}
            onGoHome={goHome}
            onDeveloping={showDeveloping}
            onSwitchMode={switchMode}
            onSocialLogin={socialLogin}
            onForgotPassword={forgotPassword}
            onResendVerification={resendVerification}
          />
        </section>
      </main>

      {dialog}
    </>
  );
}
