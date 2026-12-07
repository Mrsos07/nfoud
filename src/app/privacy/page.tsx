import { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { SITE_NAME, SITE_URL } from '@/lib/constants';

const description = `سياسة الخصوصية في ${SITE_NAME}: البيانات التي نجمعها وكيف نستخدمها ونحميها.`;

export const metadata: Metadata = {
  title: 'سياسة الخصوصية',
  description,
  alternates: {
    canonical: `${SITE_URL}/privacy`,
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    type: 'website',
    url: `${SITE_URL}/privacy`,
    title: `سياسة الخصوصية | ${SITE_NAME}`,
    description,
    siteName: SITE_NAME,
    locale: 'ar_SA',
  },
};

const sections: { title: string; items: string[] }[] = [
  {
    title: 'البيانات التي نجمعها',
    items: [
      'لا نطلب من زوار الموقع إنشاء حساب أو تقديم بيانات شخصية لتصفح الأخبار.',
      'قد نجمع بيانات تقنية عامة مثل نوع المتصفح والجهاز والصفحات التي تمت زيارتها، وذلك لتحسين أداء الموقع وأمانه.',
      'عند تواصلك معنا عبر البريد الإلكتروني نحتفظ بالمراسلة فقط للرد على استفسارك.',
    ],
  },
  {
    title: 'ملفات تعريف الارتباط (Cookies)',
    items: [
      'نستخدم ملفات تعريف الارتباط الضرورية لعمل الموقع وحفظ تفضيلات العرض مثل الوضع الليلي.',
      'يمكنك التحكم في ملفات تعريف الارتباط أو حذفها من إعدادات متصفحك.',
    ],
  },
  {
    title: 'خدمات Google',
    items: [
      'يستخدم فريق إدارة الموقع خدمة Google Search Console بصلاحية قراءة فقط للاطلاع على إحصائيات ظهور الموقع في نتائج بحث Google.',
      'تقتصر هذه البيانات على أرقام مجمّعة عن أداء الموقع (مثل النقرات ومرات الظهور)، ولا تتضمن أي بيانات شخصية عن زوار الموقع.',
      'تُحفظ بيانات الربط مع Google مشفّرة على خوادمنا، ولا تُشارك مع أي طرف ثالث، ويمكن لمالك الموقع إلغاء الربط في أي وقت.',
      'يلتزم استخدامنا للبيانات المستلمة من واجهات Google البرمجية بسياسة بيانات المستخدم لخدمات Google API، بما في ذلك متطلبات الاستخدام المحدود.',
    ],
  },
  {
    title: 'استخدام البيانات وحمايتها',
    items: [
      'نستخدم البيانات فقط لتشغيل الموقع وتحسينه وقياس أدائه.',
      'لا نبيع أي بيانات ولا نؤجرها لأي جهة.',
      'نطبّق إجراءات تقنية مناسبة لحماية البيانات من الوصول غير المصرح به.',
    ],
  },
  {
    title: 'الإحصائيات العامة',
    items: [
      'ننشر إحصائيات مجمّعة عن عدد الأخبار المنشورة وأداء الموقع في البحث، ولا تتضمن هذه الإحصائيات أي بيانات شخصية.',
    ],
  },
  {
    title: 'التعديلات على هذه السياسة',
    items: [
      'قد نحدّث سياسة الخصوصية من وقت لآخر، وتُنشر أي تعديلات على هذه الصفحة.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />

      <header className="bg-primary text-primary-foreground py-10 md:py-16 border-b-2 border-gold">
        <div className="container mx-auto px-4">
          <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-bold mb-3">سياسة الخصوصية</h1>
          <p className="text-base md:text-xl text-gold">كيف نتعامل مع بياناتك في {SITE_NAME}</p>
        </div>
      </header>

      <main className="flex-1 container mx-auto px-4 py-8 md:py-12 max-w-4xl">
        <div className="bg-card rounded-xl shadow-elegant border border-border/50 p-6 md:p-10">
          <div className="space-y-6">
            <p className="text-lg text-foreground leading-relaxed">
              نحترم في <strong>{SITE_NAME}</strong> خصوصية زوارنا، وتوضح هذه الصفحة البيانات التي نجمعها عند استخدامك
              لموقع <span dir="ltr">nfoud.com</span> وكيفية استخدامها.
            </p>

            {sections.map((section) => (
              <section key={section.title} className="space-y-3">
                <h2 className="text-xl md:text-2xl font-bold text-foreground border-r-4 border-gold pr-4">{section.title}</h2>
                <ul className="space-y-2 text-muted-foreground leading-relaxed">
                  {section.items.map((item) => (
                    <li key={item} className="flex items-start gap-2"><span className="text-gold mt-1">✦</span>{item}</li>
                  ))}
                </ul>
              </section>
            ))}

            <h2 className="text-xl md:text-2xl font-bold text-foreground border-r-4 border-gold pr-4">اتصل بنا</h2>
            <p className="text-muted-foreground">
              لأي استفسار حول الخصوصية: <a href="mailto:info@nfoud.com" className="text-gold hover:text-gold/80 font-medium transition-colors">info@nfoud.com</a>
            </p>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
