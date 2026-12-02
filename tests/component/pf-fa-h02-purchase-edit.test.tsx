// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,screen} from '@testing-library/react';
import {renderWithProviders} from '../helpers/render';
import {PurchaseInvoiceEditPage} from '../../src/pages/PurchaseInvoiceEditPage';
import {seedSettings} from '../../src/data/seed';
const f=vi.hoisted(()=>({price:0.1,update:vi.fn(),navigate:vi.fn(),error:vi.fn()}));
vi.mock('react-router-dom',async original=>({...await original<typeof import('react-router-dom')>(),useParams:()=>({id:'purchase'}),useBlocker:()=>({state:'unblocked'}),useNavigate:()=>f.navigate}));
vi.mock('../../src/store/InvoicingContext',()=>({useInvoicing:()=>({purchaseInvoices:[{id:'purchase',invoiceNumber:'P',date:'2026-10-16',supplierId:'s',supplierName:'Supplier',total:f.price===0.1?0.3:0.012,amountPaid:0,remaining:0,lines:[{id:'L',productId:'p',quantity:3,price:f.price,subtotal:f.price===0.1?0.3:0.012}]}],updatePurchaseInvoice:f.update})}));
vi.mock('../../src/store/CatalogContext',()=>({useCatalog:()=>({products:[{id:'p',code:'P',name:'Part',unit:'unit',quantity:1000,purchasePrice:0.1,avgCost:0.1,retailPrice:1,wholesalePrice:1}]})}));
vi.mock('../../src/store/SettingsContext',()=>({useSettings:()=>({settings:seedSettings})}));
vi.mock('../../src/lib/useFeatures',()=>({useFeatures:()=>({isEnabled:()=>true})}));
vi.mock('../../src/components/ui/Toast',async original=>({...await original<typeof import('../../src/components/ui/Toast')>(),useToast:()=>({success:vi.fn(),error:f.error})}));
afterEach(()=>{cleanup();vi.clearAllMocks();f.update.mockReset();f.price=0.1;});
it.each([[0.1,0.3],[0.004,0.012]])('H02 purchase edit submits exact decimal subtotal for price %s',(price,subtotal)=>{
 f.price=price;renderWithProviders(<PurchaseInvoiceEditPage/>);fireEvent.click(screen.getAllByRole('button',{name:'حفظ التعديلات'})[0]);expect(f.update).toHaveBeenCalledWith('purchase',expect.objectContaining({lines:[expect.objectContaining({quantity:3,price,subtotal})]}));
});
it('H02 rejected receiving allocation keeps the edit open and reports the error',()=>{
 f.update.mockImplementation(()=>{throw new Error('insufficient_branch_stock');});renderWithProviders(<PurchaseInvoiceEditPage/>);fireEvent.click(screen.getAllByRole('button',{name:'حفظ التعديلات'})[0]);expect(f.error).toHaveBeenCalled();expect(f.navigate).not.toHaveBeenCalled();
});
