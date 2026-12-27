import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter,useLocation} from 'react-router-dom';
import {App} from './App';
import {saleAge,type Role} from './domain';
import type {Data} from './store';
import {seedCoupons,seedExpenses,seedMenus,seedNotes,seedOrders,seedOrderTypes,seedShifts,seedSops,seedTables} from './mockData';

type ReservationFixture={id:string;businessId:string;tableId:string;tableName:string;reservedFor:string;customerName:string;phone:string;notes:string;status:'Upcoming'|'Seated'|'Completed'|'Cancelled';createdBy:string;createdByName:string;createdAt:string;updatedBy:string;updatedByName:string;updatedAt:string};
type ReservationLedgerFixture={id:string;reservationId:string;businessId:string;actorId:string;actorName:string;actorUsername:string;actorRole:string;action:string;createdAt:string;before:ReservationFixture|null;after:ReservationFixture|null};

const initial:Data={orders:seedOrders,orderTypes:seedOrderTypes,tables:seedTables,menus:seedMenus,experiments:[],coupons:seedCoupons,notes:seedNotes,expenses:seedExpenses,leaves:[],staff:[],shifts:seedShifts,shiftSessions:[{id:'shift-open',businessId:'harbor',cashierId:'test-cashier',cashierName:'Test cashier',openedAt:'2026-09-02T01:00:00.000Z',openingCash:500000}],inventory:[],inventoryMovements:[],sops:seedSops,sopHistory:[],messages:[],messagesRead:[],audit:['09:14 - Ayu created order S-104'],targets:{harbor:22000000,garden:25000000,north:18000000},planningNotes:{},schedules:{Mon:'07:00-21:00',Tue:'07:00-21:00',Wed:'07:00-21:00',Thu:'07:00-21:00',Fri:'07:00-22:00',Sat:'08:00-22:00',Sun:'08:00-20:00'}};
let serverState:Data|undefined,revision=1,authenticated=true,conflict:Data|undefined,paymentQrConfigured=false,menuImages:Record<string,string>={},menuImportError='',failNextState=false,remoteSessionCreateResponse:Promise<Response>|undefined,reservationFixtures:ReservationFixture[]=[],reservationLedger:ReservationLedgerFixture[]=[],tenantFixtures=[{id:'harbor',name:'Harbor Café',location:'Balikpapan',active:true},{id:'garden',name:'Garden Table',location:'Samarinda',active:false},{id:'north',name:'North Bakehouse',location:'Menteng',active:true}],userFixtures=[{id:'u1',displayName:'Zara Cashier',username:'zara',profileId:'system:cashier',active:true},{id:'u2',displayName:'Adi Manager',username:'adi',profileId:'custom-manager',active:false}],printerFixtures:Array<{id:string;name:string;host:string;port:number;paperWidth:58|80;enabled:boolean}>=[],printSettingsFixture={receiptPrinterId:null as string|null,kitchenPrinterId:null as string|null,autoPrintReceipt:true,autoPrintKitchen:false,receiptHeader:''},printRequests:Array<{orderId:string;type:string;auto:boolean}>=[];
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const fixtureState=()=>{const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')||'null')||{};const data={...structuredClone(initial),...saved,menus:saved.menus||structuredClone(seedMenus),tables:saved.tables||structuredClone(seedTables).map(t=>({...t,status:saved.seatStatuses?.[t.id]||t.status})),expenses:(saved.expenses||structuredClone(seedExpenses)).map((e:Data['expenses'][number])=>({...e,category:e.category?.trim()||'Uncategorized',lines:Array.isArray(e.lines)?e.lines:[]}))};if(saved.expenses)localStorage.setItem('light-pos-demo-v1',JSON.stringify(data));return data};
const sessionFor=(role=(localStorage.getItem('pos-role') as Role)||'cashier')=>({id:`test-${role}`,username:role,name:`Test ${role}`,role,businessIds:role==='superadmin'?['*']:['harbor'],csrfToken:'test-csrf',...(localStorage.getItem('pos-admin-profile')==='1'?{profileId:'tenant-admin',capabilities:['adminDashboard','manageCatalog','adminOperations','adminSop'] as const}:localStorage.getItem('pos-admin-profile')==='dashboard-only'?{profileId:'dashboard-only',capabilities:['adminDashboard'] as const}:localStorage.getItem('pos-admin-profile')==='reservations-only'?{profileId:'reservations-only',capabilities:['manageReservations'] as const}:{})});
const fetchMock=vi.fn(async(input:RequestInfo|URL,options:RequestInit={})=>{const url=new URL(String(input),'http://test.local'),path=url.pathname.replace(/^\/projects\/light-pos\/api/,'');
  if(path==='/session'&&(!options.method||options.method==='GET'))return authenticated?json({user:sessionFor()}):json({error:'Authentication required.'},401);
  if(path==='/login'&&options.method==='POST'){authenticated=true;const {username}=JSON.parse(String(options.body));return json({user:sessionFor(username as Role)});}
  if(path==='/session'&&options.method==='DELETE'){authenticated=false;return json({ok:true});}
  if(path==='/state'&&(!options.method||options.method==='GET')){if(failNextState){failNextState=false;return json({error:'Refresh failed.'},503)}return json({revision,data:structuredClone(serverState??=fixtureState())});}
  if(path==='/tenants'&&(!options.method||options.method==='GET'))return json({tenants:structuredClone(tenantFixtures)});
  if(path==='/tenants'&&options.method==='POST'){const tenant={...JSON.parse(String(options.body)),active:true};tenantFixtures.push(tenant);return json({tenant},201)}
  if(path==='/access-profiles'&&(!options.method||options.method==='GET'))return json({profiles:[{id:'system:cashier',name:'Cashier',protected:true,capabilities:['cashierDashboard'],menuScope:{mode:'all',categoryIds:[],itemIds:[]},assignedCount:2},{id:'custom-manager',name:'Floor manager',protected:false,capabilities:['managerDashboard'],menuScope:{mode:'limited',categoryIds:['Coffee'],itemIds:[]},assignedCount:0}]});
  if(path==='/access-profile-templates'&&(!options.method||options.method==='GET'))return json({profiles:[{id:'template:cashier',name:'Cashier',protected:false,capabilities:['cashierDashboard'],menuScope:{mode:'all',categoryIds:[],itemIds:[]}}]});
  if(path==='/access-profile-templates/template%3Acashier'&&options.method==='PUT')return json({ok:true});
  if(path==='/users'&&(!options.method||options.method==='GET'))return json({users:structuredClone(userFixtures)});
  if(path==='/users'&&options.method==='POST'){const body=JSON.parse(String(options.body)),newUser={id:`u-${Date.now()}`,displayName:body.displayName,username:body.username,profileId:body.profileId||'system:cashier',active:true};userFixtures.push(newUser);return json({user:newUser},201)}
  if(path==='/payment-qr'&&(!options.method||options.method==='GET'))return json(paymentQrConfigured?{configured:true,mime:'image/png',updatedAt:'2026-10-31T12:00:00.000Z'}:{configured:false});
  if(path==='/payment-qr/image'&&(!options.method||options.method==='GET'))return paymentQrConfigured?new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}}):json({error:'Payment QR not configured.'},404);
  if(path==='/payment-qr'&&options.method==='PUT'){paymentQrConfigured=true;return json({configured:true,mime:'image/png',updatedAt:'2026-10-31T12:00:00.000Z'});}
  if(path==='/payment-qr'&&options.method==='DELETE'){paymentQrConfigured=false;return json({configured:false});}
  if(path==='/remote/sessions'&&(!options.method||options.method==='GET'))return json({sessions:[],settings:{defaultMinutes:60}});
  if(path==='/remote/sessions'&&options.method==='POST')return remoteSessionCreateResponse||json({session:{id:'remote-1',businessId:'harbor',tableId:'T01',tableName:'T01',status:'open',createdByName:'Test manager',createdAt:'2026-12-13T05:00:00.000Z',expiresAt:'2026-12-13T06:00:00.000Z',requests:[]}},201);
  if(path==='/reservations/history'&&(!options.method||options.method==='GET'))return json({events:structuredClone(reservationLedger)});
  if(path==='/reservations'&&(!options.method||options.method==='GET'))return json({reservations:structuredClone(reservationFixtures.filter(row=>row.businessId===url.searchParams.get('business')))});
  if(path==='/reservations'&&options.method==='POST'){
    if((options.headers as Record<string,string>)?.['x-csrf-token']!=='test-csrf')return json({error:'Invalid CSRF token.'},403);
    const body=JSON.parse(String(options.body)),table=(serverState??fixtureState()).tables.find((row:Data['tables'][number])=>row.id===body.tableId),user=sessionFor(),now=new Date().toISOString(),reservation:ReservationFixture={id:`reservation-${reservationFixtures.length+1}`,businessId:url.searchParams.get('business')||'harbor',tableId:body.tableId,tableName:table?.name||body.tableId,reservedFor:body.reservedFor,customerName:body.customerName,phone:body.phone||'',notes:body.notes||'',status:'Upcoming',createdBy:user.id,createdByName:user.name,createdAt:now,updatedBy:user.id,updatedByName:user.name,updatedAt:now};reservationFixtures.push(reservation);reservationLedger.unshift({id:`ledger-${reservationLedger.length+1}`,reservationId:reservation.id,businessId:reservation.businessId,actorId:user.id,actorName:user.name,actorUsername:user.username,actorRole:user.role,action:'create',createdAt:now,before:null,after:structuredClone(reservation)});return json({reservation},201);
  }
  if(/^\/reservations\/[^/]+\/status$/.test(path)&&options.method==='POST'){
    const body=JSON.parse(String(options.body)),id=path.split('/')[2],index=reservationFixtures.findIndex(row=>row.id===id);if(index<0)return json({error:'Reservation not found.'},404);const before=structuredClone(reservationFixtures[index]),user=sessionFor(),now=new Date().toISOString(),reservation={...reservationFixtures[index],status:body.status as ReservationFixture['status'],updatedBy:user.id,updatedByName:user.name,updatedAt:now};reservationFixtures[index]=reservation;reservationLedger.unshift({id:`ledger-${reservationLedger.length+1}`,reservationId:id,businessId:reservation.businessId,actorId:user.id,actorName:user.name,actorUsername:user.username,actorRole:user.role,action:'status',createdAt:now,before,after:structuredClone(reservation)});return json({reservation});
  }
  if(/^\/reservations\/[^/]+$/.test(path)&&options.method==='PUT'){
    const body=JSON.parse(String(options.body)),id=path.split('/')[2],index=reservationFixtures.findIndex(row=>row.id===id);if(index<0)return json({error:'Reservation not found.'},404);const before=structuredClone(reservationFixtures[index]),table=(serverState??fixtureState()).tables.find((row:Data['tables'][number])=>row.id===body.tableId),user=sessionFor(),now=new Date().toISOString(),reservation={...reservationFixtures[index],tableId:body.tableId,tableName:table?.name||body.tableId,reservedFor:body.reservedFor,customerName:body.customerName,phone:body.phone||'',notes:body.notes||'',updatedBy:user.id,updatedByName:user.name,updatedAt:now};reservationFixtures[index]=reservation;reservationLedger.unshift({id:`ledger-${reservationLedger.length+1}`,reservationId:id,businessId:reservation.businessId,actorId:user.id,actorName:user.name,actorUsername:user.username,actorRole:user.role,action:'edit',createdAt:now,before,after:structuredClone(reservation)});return json({reservation});
  }
  if(/^\/reservations\/[^/]+$/.test(path)&&options.method==='DELETE'){
    const id=path.split('/')[2],index=reservationFixtures.findIndex(row=>row.id===id);if(index<0)return json({error:'Reservation not found.'},404);const before=reservationFixtures[index],user=sessionFor();reservationFixtures.splice(index,1);reservationLedger.unshift({id:`ledger-${reservationLedger.length+1}`,reservationId:id,businessId:before.businessId,actorId:user.id,actorName:user.name,actorUsername:user.username,actorRole:user.role,action:'delete',createdAt:new Date().toISOString(),before,after:null});return json({ok:true});
  }
  if(path==='/menu-images'&&(!options.method||options.method==='GET'))return json({images:Object.entries(menuImages).map(([menuId,updatedAt])=>({menuId,updatedAt}))});
  if(path==='/menu-image'&&options.method==='PUT'){const menuId=url.searchParams.get('menuId')!;menuImages[menuId]='2026-11-01T00:00:00.000Z';return json({menuId,updatedAt:menuImages[menuId]});}
  if(path==='/menu-image'&&options.method==='DELETE'){const menuId=url.searchParams.get('menuId')!;delete menuImages[menuId];return json({menuId,removed:true});}
  if(path==='/menu-image'&&(!options.method||options.method==='GET'))return new Response(new Uint8Array([137,80,78,71]),{headers:{'content-type':'image/png'}});
  if(path==='/printers'&&(!options.method||options.method==='GET'))return json({printers:structuredClone(printerFixtures),settings:{...printSettingsFixture,updatedAt:null},paperWidths:[58,80]});
  if(path==='/receipt-header'&&(!options.method||options.method==='GET'))return json({header:printSettingsFixture.receiptHeader});
  if(path==='/printers'&&options.method==='POST'){const body=JSON.parse(String(options.body)),printer={id:`printer-${printerFixtures.length+1}`,...body};printerFixtures.push(printer);return json({printer},201)}
  if(path.startsWith('/printers/')&&path.endsWith('/test')&&options.method==='POST'){const id=path.split('/')[2],printer=printerFixtures.find(item=>item.id===id);return json({ok:true,printerName:printer?.name||'Printer'})}
  if(path.startsWith('/printers/')&&options.method==='PUT'){const id=path.split('/')[2],body=JSON.parse(String(options.body)),index=printerFixtures.findIndex(item=>item.id===id);printerFixtures[index]={id,...body};return json({printer:printerFixtures[index]})}
  if(path.startsWith('/printers/')&&options.method==='DELETE'){const id=path.split('/')[2];printerFixtures=printerFixtures.filter(item=>item.id!==id);if(printSettingsFixture.receiptPrinterId===id)printSettingsFixture.receiptPrinterId=null;if(printSettingsFixture.kitchenPrinterId===id)printSettingsFixture.kitchenPrinterId=null;return json({ok:true})}
  if(path==='/print-settings'&&options.method==='PUT'){const body=JSON.parse(String(options.body));printSettingsFixture={receiptPrinterId:body.receiptPrinterId,kitchenPrinterId:body.kitchenPrinterId,autoPrintReceipt:body.autoPrintReceipt,autoPrintKitchen:body.autoPrintKitchen,receiptHeader:body.receiptHeader};return json({settings:{...printSettingsFixture,updatedAt:null}})}
  if(path==='/print'&&options.method==='POST'){const body=JSON.parse(String(options.body));printRequests.push(body);return json({printed:true,printerId:'printer-1',printerName:'Front printer'})}
  if(path==='/ai/menu-parsing'&&options.method==='POST')return json({items:[{sourcePhoto:0,sourceLabel:'menu.png',name:'Photo Kopi',description:'Printed menu',category:'Coffee',price:36000,warnings:[]},{sourcePhoto:0,sourceLabel:'menu.png',name:'Cappuccino',description:'Duplicate',category:'Coffee',price:30000,warnings:[]}]});
  if(path==='/menu'&&options.method==='POST'){if(menuImportError)return json({error:menuImportError},409);const items=JSON.parse(String(options.body));serverState={...(serverState??fixtureState()),menus:[...(serverState??fixtureState()).menus,...items.map((item:{name:string;description:string;category:string;price:number})=>({id:crypto.randomUUID(),name:item.name,category:item.category,price:item.price,cost:0,available:true,availability:'available',archived:false,icon:'◇',currentVersion:1,versions:[{...item,version:1,ingredients:[],createdAt:new Date().toISOString()}]}))]};return json({data:structuredClone(serverState)},201)}
  if(path.startsWith('/order-menu')&&options.method==='POST'){const item=JSON.parse(String(options.body)),menu={id:crypto.randomUUID(),kind:'item',name:item.name,category:'Custom',price:item.price,cost:0,available:true,availability:'available',archived:false,icon:'◇',currentVersion:1,reviewStatus:'pending',createdFrom:'order-entry',versions:[{version:1,name:item.name,description:'',category:'Custom',price:item.price,ingredients:[],createdAt:new Date().toISOString()}]};serverState={...(serverState??fixtureState()),menus:[...(serverState??fixtureState()).menus,menu]};return json({menu,revision:++revision,data:structuredClone(serverState)},201)}
  if(path==='/state'&&options.method==='PUT'){
    const request=JSON.parse(String(options.body));
    if(options.headers instanceof Headers?options.headers.get('x-csrf-token')!=='test-csrf':(options.headers as Record<string,string>)?.['x-csrf-token']!=='test-csrf')return json({error:'Invalid CSRF token.'},403);
    if(conflict){serverState=structuredClone(conflict);conflict=undefined;return json({error:'Revision conflict.',revision:++revision,data:structuredClone(serverState)},409);}
    serverState=structuredClone(request.data);localStorage.setItem('light-pos-demo-v1',JSON.stringify(serverState));return json({revision:++revision,data:structuredClone(serverState)});
  }
  return json({error:'Not found.'},404);
});
const Location=()=>{const location=useLocation();return <div data-testid="location">{location.pathname}</div>};
const renderApp=async(path:string)=>{render(<MemoryRouter initialEntries={[path]}><App/><Location/></MemoryRouter>);await waitFor(()=>expect(screen.queryByLabelText('Loading session')).not.toBeInTheDocument())};

beforeEach(()=>{serverState=undefined;revision=1;authenticated=true;conflict=undefined;paymentQrConfigured=false;menuImages={};menuImportError='';failNextState=false;remoteSessionCreateResponse=undefined;reservationFixtures=[];reservationLedger=[];printerFixtures=[];printSettingsFixture={receiptPrinterId:null,kitchenPrinterId:null,autoPrintReceipt:true,autoPrintKitchen:false,receiptHeader:''};printRequests=[];tenantFixtures=[{id:'harbor',name:'Harbor Café',location:'Balikpapan',active:true},{id:'garden',name:'Garden Table',location:'Samarinda',active:false},{id:'north',name:'North Bakehouse',location:'Menteng',active:true}];userFixtures=[{id:'u1',displayName:'Zara Cashier',username:'zara',profileId:'system:cashier',active:true},{id:'u2',displayName:'Adi Manager',username:'adi',profileId:'custom-manager',active:false}];vi.stubGlobal('fetch',fetchMock);fetchMock.mockClear()});
afterEach(()=>{vi.useRealTimers();cleanup();localStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals()});

describe('shadcn page controls',()=>{
  it('does not route controls through the removed atoms compatibility module',async()=>{
    const modules=import.meta.glob('./{pages,components}/*.tsx',{query:'?raw',import:'default',eager:true}) as Record<string,string>;
    for(const[path,source]of Object.entries(modules))expect(source,path).not.toMatch(/from\s*['"][^'"]*atoms['"]/);
  });
});

describe('representative workflows',()=>{
  it('creates a persistent custom menu from order entry and exposes it for admin review',async()=>{
    await renderApp('/cashier/order');const u=userEvent.setup();await u.click(screen.getByRole('button',{name:'Add custom menu'}));const dialog=screen.getByRole('dialog',{name:'Add custom menu'});await u.type(within(dialog).getByLabelText('Menu name'),'Counter Special');await u.type(within(dialog).getByLabelText('Price'),'27500');await u.click(within(dialog).getByRole('button',{name:'Create and add'}));
    expect(await screen.findByText('Counter Special',{selector:'.cart-line strong'})).toBeInTheDocument();expect(screen.getByRole('button',{name:/Counter Special.*Custom/})).toBeInTheDocument();
    cleanup();localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');await u.click(screen.getByRole('button',{name:'Pending review'}));const card=screen.getByText('Counter Special').closest<HTMLElement>('.card')!;expect(card).toHaveTextContent('Pending review');await u.click(within(card).getByRole('button',{name:'Mark reviewed'}));expect(screen.queryByText('Counter Special')).not.toBeInTheDocument();
  });
  it('keeps a committed custom menu in the cart when catalog refresh fails',async()=>{
    await renderApp('/cashier/order');const u=userEvent.setup();await u.click(screen.getByRole('button',{name:'Add custom menu'}));const dialog=screen.getByRole('dialog',{name:'Add custom menu'});await u.type(within(dialog).getByLabelText('Menu name'),'Refresh-safe special');await u.type(within(dialog).getByLabelText('Price'),'28000');failNextState=true;await u.click(within(dialog).getByRole('button',{name:'Create and add'}));expect(await screen.findByText('Refresh-safe special',{selector:'.cart-line strong'})).toBeInTheDocument();expect(screen.queryByRole('dialog',{name:'Add custom menu'})).not.toBeInTheDocument();
  });
  it('uses the assigned admin profile for navigation when the legacy role is cashier',async()=>{localStorage.setItem('pos-role','cashier');localStorage.setItem('pos-admin-profile','1');await renderApp('/');await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));const sidebar=screen.getByRole('dialog',{name:'Navigation'});expect(within(sidebar).getByText('Operations')).toBeInTheDocument();expect(within(sidebar).getByText('Catalogue')).toBeInTheDocument();expect(within(sidebar).getByText('Administration')).toBeInTheDocument();expect(within(sidebar).getByRole('link',{name:'Menu catalog'})).toBeInTheDocument()});

  it('resets the route on logout',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/admin/users');await userEvent.click(screen.getByRole('button',{name:/sign out/i}));expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)});

  it('puts messages in the header and accessible logout in the sidebar for every role',async()=>{for(const role of ['cashier','manager','admin','superadmin','kitchen'] as const){cleanup();authenticated=true;serverState=undefined;localStorage.setItem('pos-role',role);await renderApp('/');expect(within(document.querySelector('.topbar')!).getByRole('button',{name:/Messages \(\d+ unread\)/})).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));const sidebar=screen.getByRole('dialog',{name:'Navigation'});expect(within(sidebar).getByRole('navigation',{name:`${role} navigation`})).toBeInTheDocument();expect(within(sidebar).getByRole('button',{name:/sign out|logout/i})).toBeInTheDocument();expect(within(document.querySelector('.topbar')!).queryByRole('button',{name:/sign out|logout/i})).not.toBeInTheDocument();await userEvent.click(within(sidebar).getByRole('button',{name:/sign out|logout/i}));expect(await screen.findByRole('heading',{name:'Sign in to your workspace'})).toBeInTheDocument()}});

  it('opens persisted messages, reports unread state, marks read, and dismisses accessibly',async()=>{
    localStorage.setItem('pos-role','cashier');localStorage.setItem('light-pos-demo-v1',JSON.stringify({messages:[{id:'new',from:'Manager · Harbor',text:'Brief the lunch team.',time:'Today · 08:10'},{id:'read',from:'Operations',text:'Refrigeration log complete.',time:'Yesterday · 17:45'}],messagesRead:['read']}));await renderApp('/cashier/dashboard');
    const trigger=screen.getByRole('button',{name:'Messages (1 unread)'});expect(trigger).toHaveTextContent('1');expect(trigger).toHaveAttribute('aria-expanded','false');expect(trigger).toHaveAttribute('aria-controls','messages-panel');trigger.focus();await userEvent.keyboard('{Enter}');
    const panel=screen.getByRole('dialog',{name:'Messages'});expect(trigger).toHaveAttribute('aria-expanded','true');expect(panel).toHaveTextContent('Brief the lunch team.');expect(panel).toHaveTextContent('Refrigeration log complete.');expect(screen.getByRole('button',{name:'Close messages'})).toHaveFocus();
    await userEvent.click(screen.getByRole('button',{name:'Mark message from Manager · Harbor as read'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Messages (0 unread)'})).not.toHaveTextContent('1'));expect(serverState?.messagesRead).toEqual(expect.arrayContaining(['read','new']));
    await userEvent.keyboard('{Escape}');expect(screen.queryByRole('dialog',{name:'Messages'})).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Messages (0 unread)'})).toHaveFocus();
  });

  it('puts user and one searchable tenant select in the sidebar',async()=>{localStorage.setItem('pos-role','superadmin');await renderApp('/');expect(within(document.querySelector('.topbar')!).queryByLabelText('Business')).not.toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));const sidebar=screen.getByRole('dialog',{name:'Navigation'});expect(within(sidebar).getByText('Test superadmin')).toBeInTheDocument();expect(within(sidebar).getByText(/@superadmin/)).toBeInTheDocument();expect(within(sidebar).queryByRole('searchbox',{name:'Find tenant'})).not.toBeInTheDocument();const tenant=within(sidebar).getByRole('combobox',{name:'Business'});expect(tenant).toHaveValue('All businesses');await userEvent.clear(tenant);await userEvent.type(tenant,'garden');expect(within(sidebar).queryByRole('option',{name:'Harbor Café'})).not.toBeInTheDocument();await userEvent.click(within(sidebar).getByRole('option',{name:'Garden Table'}));expect(tenant).toHaveValue('Garden Table')});

  it('lands tenant admin on its dashboard without global choices and superadmin on the portfolio',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/');expect(await screen.findByRole('heading',{name:'Tenant admin dashboard'})).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));let sidebar=screen.getByRole('dialog',{name:'Navigation'}),selector=within(sidebar).getByLabelText('Business');expect(selector).toHaveValue('Harbor Café');await userEvent.click(selector);expect(within(sidebar).queryByRole('option',{name:'All businesses'})).not.toBeInTheDocument();cleanup();localStorage.setItem('pos-role','superadmin');await renderApp('/');expect(await screen.findByRole('heading',{name:'Business portfolio'})).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));sidebar=screen.getByRole('dialog',{name:'Navigation'});selector=within(sidebar).getByLabelText('Business');expect(selector).toHaveValue('All businesses');await userEvent.click(selector);for(const name of ['All businesses','Harbor Café','Garden Table','North Bakehouse'])expect(within(sidebar).getByRole('option',{name})).toBeInTheDocument()});

  it('restricts tenant management to superadmin and provides searchable tenant table modal forms',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/admin/tenants');expect(screen.getByRole('heading',{name:'Access unavailable'})).toBeInTheDocument();expect(screen.queryByRole('link',{name:'Tenants'})).not.toBeInTheDocument();cleanup();localStorage.setItem('pos-role','superadmin');await renderApp('/admin/tenants');expect(await screen.findByRole('heading',{name:'Tenants'})).toBeInTheDocument();const table=screen.getByRole('table',{name:'Tenants'});expect(table).toBeInTheDocument();expect(within(table).getByText('Harbor Café')).toBeInTheDocument();await userEvent.type(screen.getByRole('searchbox',{name:'Quick search'}),'garden');expect(within(table).queryByText('Harbor Café')).not.toBeInTheDocument();expect(within(table).getByText('Garden Table')).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Add tenant'}));expect(screen.getByRole('dialog',{name:'Add tenant'})).toBeInTheDocument()});

  it('adds a created tenant to the sidebar business selector immediately',async()=>{localStorage.setItem('pos-role','superadmin');await renderApp('/admin/tenants');await userEvent.click(await screen.findByRole('button',{name:'Add tenant'}));await userEvent.type(screen.getByLabelText('Tenant ID'),'sunset');await userEvent.type(screen.getByLabelText('Tenant name'),'Sunset Bistro');await userEvent.type(screen.getByLabelText('Location'),'Bandung');await userEvent.click(screen.getByRole('button',{name:'Save tenant'}));await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));const sidebar=screen.getByRole('dialog',{name:'Navigation'});await userEvent.click(within(sidebar).getByLabelText('Business'));expect(within(sidebar).getByRole('option',{name:'Sunset Bistro'})).toBeInTheDocument()});

  it('shows users and roles as searchable filtered tables and edits them in aligned modals',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/admin/users-access');expect(await screen.findByRole('heading',{name:'Users & roles'})).toBeInTheDocument();expect(screen.queryByText('Sample operational data')).not.toBeInTheDocument();expect(screen.getByRole('tab',{name:'Roles'})).toBeInTheDocument();expect(screen.queryByText(/Access profiles/i)).not.toBeInTheDocument();expect(screen.getByRole('table',{name:'Users'})).toBeInTheDocument();expect(screen.getByRole('status')).toHaveTextContent('2 results');await userEvent.selectOptions(screen.getByLabelText('Status'),'Inactive');expect(screen.getByText('Adi Manager')).toBeInTheDocument();expect(screen.queryByText('Zara Cashier')).not.toBeInTheDocument();expect(screen.getByRole('status')).toHaveTextContent('1 result');await userEvent.click(screen.getByRole('button',{name:'Edit Adi Manager'}));const dialog=screen.getByRole('dialog',{name:'Edit user'});expect(dialog).toBeInTheDocument();expect(within(dialog).getByLabelText('Role').closest('.field')).toBeInTheDocument();expect(within(dialog).getByLabelText('Active').closest('.checkbox-field')).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Close dialog'}));await userEvent.click(screen.getByRole('tab',{name:'Roles'}));expect(screen.getByRole('table',{name:'Roles'})).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'New role'}));expect(screen.getByRole('dialog',{name:'Create role'})).toBeInTheDocument()});

  it('keeps tenant role edit actions visible in the mobile table',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/admin/users-access');await userEvent.click(await screen.findByRole('tab',{name:'Roles'}));expect(screen.getByRole('button',{name:'Edit Floor manager'})).toBeInTheDocument();const styles=(await import('./styles.css?raw')).default;expect(styles).not.toMatch(/nth-child\(4\)[^}]*display:none/)});

  it('shows a superadmin-only Template Roles tab',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/admin/users-access');expect(await screen.findByRole('heading',{name:'Users & roles'})).toBeInTheDocument();expect(screen.queryByRole('tab',{name:'Template Roles'})).not.toBeInTheDocument();cleanup();localStorage.setItem('pos-role','superadmin');await renderApp('/admin/users-access');expect(await screen.findByRole('tab',{name:'Template Roles'})).toBeInTheDocument();await userEvent.click(screen.getByRole('tab',{name:'Template Roles'}));expect(screen.getByRole('table',{name:'Template Roles'})).toBeInTheDocument()});

  it('shows newest sale age with a full WIB timestamp and routes unset targets to configuration',async()=>{
    const now=new Date('2026-12-13T06:00:00.000Z').getTime();vi.spyOn(Date,'now').mockReturnValue(now);const createdAt=new Date(now-11*60000-59000),full=new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'}).format(createdAt).replace(' pukul ', ', ');expect(saleAge(createdAt)).toBe('11 menit lalu');localStorage.setItem('pos-role','admin');localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'latest',businessId:'harbor',createdAt:createdAt.toISOString(),service:'Takeaway',status:'Completed',payment:'Cash',lines:[],subtotal:10000,discount:0,tax:1000,total:11000}],targets:{}}));await renderApp('/admin/dashboard');
    expect(screen.getByText('11 menit lalu')).toBeInTheDocument();expect(screen.getByText(`${full} WIB`)).toBeInTheDocument();expect(screen.getByText(/Target belum diatur/)).toBeInTheDocument();expect(screen.getByRole('link',{name:'Atur target'})).toHaveAttribute('href','/admin/operations');expect(screen.queryByRole('progressbar',{name:'Monthly target'})).not.toBeInTheDocument();
    cleanup();serverState=undefined;localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[],targets:{harbor:0}}));await renderApp('/admin/dashboard');expect(screen.getByText(/Target belum diatur/)).toBeInTheDocument();expect(screen.queryByRole('progressbar',{name:'Monthly target'})).not.toBeInTheDocument();
    cleanup();serverState=undefined;localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[],targets:{harbor:100000}}));await renderApp('/admin/dashboard');expect(screen.getByRole('progressbar',{name:'Monthly target'})).toBeInTheDocument();expect(screen.queryByText(/Target belum diatur/)).not.toBeInTheDocument();
  });

  it('hides the unset-target configuration CTA without admin operations access',async()=>{
    localStorage.setItem('pos-role','admin');localStorage.setItem('pos-admin-profile','dashboard-only');localStorage.setItem('light-pos-demo-v1',JSON.stringify({targets:{}}));await renderApp('/admin/dashboard');expect(screen.getByText(/Target belum diatur/)).toBeInTheDocument();expect(screen.queryByRole('link',{name:'Atur target'})).not.toBeInTheDocument();
  });

  it('shows one actionable Insights empty state and restores charts when paid orders exist',async()=>{
    localStorage.setItem('pos-role','admin');localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[]}));await renderApp('/admin/insights');expect(screen.getByText('No paid orders to analyse')).toBeInTheDocument();expect(screen.getByText(/completed order with a recorded payment/i)).toBeInTheDocument();expect(screen.getByRole('link',{name:'Create a new order'})).toHaveAttribute('href','/admin/order');expect(screen.queryByText('Busiest hours')).not.toBeInTheDocument();
    cleanup();serverState=undefined;localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'paid',businessId:'harbor',createdAt:new Date().toISOString(),service:'Takeaway',status:'Completed',payment:'Cash',lines:[],subtotal:10000,discount:0,tax:1000,total:11000}]}));await renderApp('/admin/insights');expect(screen.getByText('Busiest hours')).toBeInTheDocument();expect(screen.queryByText('No paid orders to analyse')).not.toBeInTheDocument();
  });

  it('explains missing published SOPs and only lets authorized admins manage templates',async()=>{
    localStorage.setItem('pos-role','manager');localStorage.setItem('light-pos-demo-v1',JSON.stringify({sops:[]}));await renderApp('/manager/sop');expect(screen.getByText('No published SOP templates')).toBeInTheDocument();expect(screen.getByText(/admin must create and publish/i)).toBeInTheDocument();expect(screen.queryByRole('link',{name:'Manage SOP templates'})).not.toBeInTheDocument();
    cleanup();serverState=undefined;localStorage.setItem('pos-role','admin');await renderApp('/admin/run-sop');expect(screen.getByRole('link',{name:'Manage SOP templates'})).toHaveAttribute('href','/admin/sop');
  });

  it('lets only superadmins edit and reload template roles through the template endpoint',async()=>{localStorage.setItem('pos-role','superadmin');await renderApp('/admin/users-access');await userEvent.click(await screen.findByRole('tab',{name:'Template Roles'}));await userEvent.click(await screen.findByRole('button',{name:'Edit Cashier'}));await userEvent.clear(screen.getByLabelText('Role name'));await userEvent.type(screen.getByLabelText('Role name'),'Default Cashier');await userEvent.click(screen.getByRole('button',{name:'Save role'}));await waitFor(()=>expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/access-profile-templates/template%3Acashier'),expect.objectContaining({method:'PUT'})));expect(fetchMock.mock.calls.filter(([input,options])=>String(input).includes('/access-profile-templates')&&(!options?.method||options.method==='GET'))).toHaveLength(2)});

  it('creates a new user in a modal and lists it in the table',async()=>{localStorage.setItem('pos-role','admin');await renderApp('/admin/users-access');await userEvent.click(await screen.findByRole('button',{name:'Create user'}));const dialog=screen.getByRole('dialog',{name:'Create user'});expect(dialog).toBeInTheDocument();await userEvent.type(screen.getByLabelText('Display name'),'Budi Supervisor');await userEvent.type(screen.getByLabelText('Username'),'budi');await userEvent.type(screen.getByLabelText('Password'),'secret-password-123');await userEvent.click(within(dialog).getByRole('button',{name:'Create user'}));expect(await screen.findByText('Budi Supervisor')).toBeInTheDocument()});

  it('lets tenant admins configure a validated payment QR and requires one selected tenant',async()=>{vi.spyOn(window,'confirm').mockReturnValue(true);localStorage.setItem('pos-role','admin');await renderApp('/admin/payment-qr');expect(await screen.findByRole('heading',{name:'Payment QR'})).toBeInTheDocument();expect(screen.getByText('No payment QR configured.')).toBeInTheDocument();const input=screen.getByLabelText('QR image');await userEvent.upload(input,new File([new Uint8Array([137,80,78,71])],'qr.png',{type:'image/png'}));await userEvent.click(screen.getByRole('button',{name:'Upload QR'}));expect(await screen.findByRole('img',{name:'Payment QR for Harbor Café'})).toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Remove QR'}));await userEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Remove QR'}));expect(await screen.findByText('No payment QR configured.')).toBeInTheDocument();cleanup();localStorage.setItem('pos-role','superadmin');await renderApp('/admin/payment-qr');expect(screen.getByText('Select one tenant to configure its payment QR.')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Upload QR'})).toBeDisabled()});

  it('configures thermal printers and auto-print routing for one tenant',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/printers');
    expect(await screen.findByRole('heading',{name:'Printers & printing'})).toBeInTheDocument();
    expect(screen.getByText('No printers configured for this tenant.')).toBeInTheDocument();
    expect(screen.getByLabelText('Auto-print receipt after payment')).toBeChecked();
    expect(screen.getByLabelText('Auto-print kitchen ticket when an order is sent to the kitchen')).not.toBeChecked();
    expect(screen.getByRole('button',{name:'Download sample JPG'})).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:'Add printer'}));
    await userEvent.type(screen.getByLabelText('Printer name'),'Front printer');
    await userEvent.type(screen.getByLabelText('Host or IP'),'192.168.1.50');
    await userEvent.click(screen.getByRole('button',{name:'Save printer'}));
    expect(await screen.findByRole('button',{name:'Edit Front printer'})).toBeInTheDocument();
    expect(screen.getByText('Printer added.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Receipt printer'),'printer-1');
    await userEvent.type(screen.getByLabelText('Receipt header phrase'),'Jl. Kemang Raya 12');
    await userEvent.click(screen.getByRole('button',{name:'Save print routing'}));
    expect(await screen.findByText('Print routing saved.')).toBeInTheDocument();
    expect(printSettingsFixture.receiptPrinterId).toBe('printer-1');
    expect(printSettingsFixture.receiptHeader).toBe('Jl. Kemang Raya 12');
    await userEvent.click(screen.getByLabelText('Auto-print kitchen ticket when an order is sent to the kitchen'));
    await userEvent.click(screen.getByRole('button',{name:'Save print routing'}));
    await waitFor(()=>expect(printSettingsFixture.autoPrintKitchen).toBe(true));
    await userEvent.click(screen.getByRole('button',{name:'Test Front printer'}));
    expect(await screen.findByText('Test ticket sent to Front printer.')).toBeInTheDocument();
  });

  it('auto-prints a receipt and kitchen ticket after payment and allows manual copies',async()=>{
    paymentQrConfigured=true;await renderApp('/cashier/order');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));await u.click(screen.getByRole('button',{name:/Add to order/}));await u.click(screen.getByRole('button',{name:/^T01/}));await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);await u.click(screen.getByRole('button',{name:/QRIS/}));await u.click(screen.getByRole('button',{name:/Payment received/}));
    await waitFor(()=>expect(printRequests.filter(request=>request.auto)).toHaveLength(2));
    expect(printRequests.filter(request=>request.auto).map(request=>request.type).sort()).toEqual(['kitchen','receipt']);
    expect(screen.getByRole('button',{name:'Save receipt as JPG'})).toBeInTheDocument();
    const actions=screen.getByRole('button',{name:'Start next order'}).parentElement!;
    expect(actions.firstElementChild).toHaveTextContent('Start next order');
    await u.click(screen.getByRole('button',{name:'Print receipt'}));
    await waitFor(()=>expect(printRequests.some(request=>!request.auto&&request.type==='receipt')).toBe(true));
    await u.click(screen.getByRole('button',{name:'Print kitchen order'}));
    await waitFor(()=>expect(printRequests.some(request=>!request.auto&&request.type==='kitchen')).toBe(true));
  });

  it('shows only a configured tenant QR for QRIS and fails closed when absent',async()=>{
    await renderApp('/cashier/order');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));await u.click(screen.getByRole('button',{name:/Add to order/}));await u.click(screen.getByRole('button',{name:/^T01/}));await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);
    expect(screen.getByRole('button',{name:/QRIS/})).toBeDisabled();
    expect(screen.getByText(/No tenant payment QR configured/)).toBeInTheDocument();
    expect(serverState?.orders).toHaveLength(initial.orders.length);
    paymentQrConfigured=true;cleanup();serverState=undefined;
    await renderApp('/cashier/order');
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));await u.click(screen.getByRole('button',{name:/Add to order/}));await u.click(screen.getByRole('button',{name:/^T01/}));await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);await u.click(screen.getByRole('button',{name:/QRIS/}));
    expect(await screen.findByRole('img',{name:'Payment QR for Harbor Café'})).toBeInTheDocument();
    expect(screen.getByText(/Ask the customer to scan/)).toBeInTheDocument();
    expect(screen.getByRole('button',{name:/Payment received/})).toBeInTheDocument()
  });
  it('resumes the complete held-order context from immutable snapshots',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'HELD-1',businessId:'harbor',createdAt:'2026-09-02T10:00:00Z',service:'Dine In',tableIds:['T01','T07'],status:'Held',lines:[{id:'saved',menuId:'missing-now',name:'Saved special',price:41000,qty:2,modifier:'Less sweet',note:'No foam'}],subtotal:82000,discount:8200,tax:7380,total:81180,coupon:'REVIEW10'}]}));
    await renderApp('/cashier/order');await userEvent.click(screen.getByRole('button',{name:'1 held order'}));expect(screen.getByRole('dialog',{name:'Held orders'})).toHaveTextContent('HELD-1');await userEvent.click(screen.getByRole('button',{name:/Restore HELD-1/}));
    expect(screen.queryByRole('dialog',{name:'Held orders'})).not.toBeInTheDocument();
    expect(screen.getByText('Saved special').closest<HTMLElement>('.cart-line')).toHaveTextContent('Less sweet · No foam');expect(screen.getByText('Saved special').closest<HTMLElement>('.cart-line')).toHaveTextContent(/82\.000/);
    expect(screen.getByRole('button',{name:'Dine In'})).toHaveAttribute('aria-pressed','true');expect(screen.getByRole('button',{name:/^T01/})).toHaveAttribute('aria-pressed','true');expect(screen.getByRole('button',{name:/^T07/})).toHaveAttribute('aria-pressed','true');expect(screen.getByText(/Discount · REVIEW10/)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders).toEqual([]);
  });

  it('shows every held order behind the header count',async()=>{
    const held=(id:string,service:string,total:number)=>({id,businessId:'harbor',createdAt:'2026-09-02T10:00:00Z',service,status:'Held',lines:[{id:`${id}-line`,menuId:'cap',name:`Item ${id}`,price:total,qty:1}],subtotal:total,discount:0,tax:0,total});localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[held('HELD-A','Takeaway',20000),held('HELD-B','Delivery',30000)]}));
    await renderApp('/cashier/order');await userEvent.click(screen.getByRole('button',{name:'2 held orders'}));const dialog=screen.getByRole('dialog',{name:'Held orders'});expect(within(dialog).getByRole('button',{name:/Restore HELD-A/})).toHaveTextContent('Takeaway');expect(within(dialog).getByRole('button',{name:/Restore HELD-B/})).toHaveTextContent('Delivery');
  });

  it('preserves the active cart and held order when resume replacement is cancelled',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'HELD-2',businessId:'harbor',createdAt:'2026-09-02T10:00:00Z',service:'Takeaway',status:'Held',lines:[{id:'saved',menuId:'cross',name:'Held pastry',price:26000,qty:1}],subtotal:26000,discount:0,tax:2600,total:28600}]}));
    await renderApp('/cashier/order');await userEvent.click(screen.getAllByRole('button',{name:/Cappuccino/i})[0]);await userEvent.click(screen.getByRole('button',{name:/Add to order/}));await userEvent.click(screen.getByRole('button',{name:'1 held order'}));await userEvent.click(screen.getByRole('button',{name:/Restore HELD-2/}));
    const confirmation=screen.getByRole('dialog',{name:'Replace current order?'});expect(confirmation).toHaveTextContent('HELD-2');await userEvent.click(within(confirmation).getByRole('button',{name:'Cancel'}));
    expect(screen.getByRole('dialog',{name:'Held orders'})).toBeInTheDocument();expect(screen.getByRole('button',{name:'Cappuccino Standard'})).toBeInTheDocument();expect(screen.queryByText('Held pastry')).not.toBeInTheDocument();expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders[0].id).toBe('HELD-2');
    await userEvent.click(screen.getByRole('button',{name:/Restore HELD-2/}));await userEvent.click(screen.getByRole('button',{name:'Replace order'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(screen.getByText('Held pastry')).toBeInTheDocument();expect(screen.queryByText('Cappuccino',{selector:'.cart-line strong'})).not.toBeInTheDocument();expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders).toEqual([]);
  });

  it('retains a held order until restoration succeeds and notices an unavailable coupon',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'HELD-3',businessId:'harbor',createdAt:'2026-09-02T10:00:00Z',service:'Dine In',table:'T01',status:'Held',lines:[{id:'saved',menuId:'cap',name:'Saved coffee',price:30000,qty:1}],subtotal:30000,discount:15000,tax:1500,total:16500,coupon:'HEMAT15K'}]}));
    await renderApp('/cashier/order');await userEvent.click(screen.getByRole('button',{name:'1 held order'}));await userEvent.click(screen.getByRole('button',{name:/Restore HELD-3/}));
    expect(screen.getByRole('alert')).toHaveTextContent('Coupon HEMAT15K is unavailable');expect(screen.queryByText(/Discount ·/)).not.toBeInTheDocument();expect(screen.getByText(/30\.000/,{selector:'.totals b'})).toBeInTheDocument();expect(screen.getByRole('button',{name:/^T01/})).toHaveAttribute('aria-pressed','true');expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders).toEqual([]);
  });

  it('renders the default current-session catalog read-only for Display',async()=>{
    localStorage.setItem('pos-role','display');
    await renderApp('/display/dashboard');
    expect(screen.getByRole('heading',{name:'Menu display'})).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByText('Cappuccino').closest<HTMLElement>('article')).toHaveTextContent(/Rp\s*32\.000/);
    expect(screen.getByText('Banana loaf').closest<HTMLElement>('article')).toHaveTextContent('Sold out');
    expect(within(screen.getByRole('main')).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link',{name:/New order|Checkout|Expenses|Menu lab/i})).not.toBeInTheDocument();
  });

  it('uses the active experiment catalog and hides archived and private details on Display',async()=>{
    const item=(id:string,name:string,price:number,archived=false)=>({id,kind:'item',name,category:'Specials',price,cost:0,available:true,icon:'x',archived,currentVersion:1,availability:id==='low'?'low':'available',versions:[{version:1,name,description:`${name} description`,category:'Specials',price,createdAt:'now',ingredients:[{id:`${id}-public`,name:'Public ingredient',hidden:false},{id:`${id}-private`,name:'Secret ingredient',hidden:true}]}]});
    const activeMenus=[item('low','Experiment coffee',41000),item('side','Experiment pastry',19000),item('old','Archived special',10000,true),{...item('set','Experiment set',55000),kind:'bundle' as const,versions:[{version:1,name:'Experiment set',description:'A complete set',category:'Bundles',price:55000,createdAt:'now',ingredients:[],components:[{menuId:'low',quantity:1},{menuId:'side',quantity:2}]}]}];
    localStorage.setItem('pos-role','display');localStorage.setItem('light-pos-demo-v1',JSON.stringify({experiments:[{id:'active',name:'Active',assumptions:'',menuDrafts:activeMenus,dailyTargets:{},status:'active'}]}));
    await renderApp('/display/dashboard');
    expect(screen.getByText('Experiment coffee').closest<HTMLElement>('article')).toHaveTextContent(/Rp\s*41\.000/);
    expect(screen.getByText('Experiment coffee').closest<HTMLElement>('article')).toHaveTextContent('Low');
    expect(screen.getByText('Experiment set').closest<HTMLElement>('article')).toHaveTextContent('1 × Experiment coffee, 2 × Experiment pastry');
    expect(screen.queryByText('Cappuccino')).not.toBeInTheDocument();expect(screen.queryByText('Archived special')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Public ingredient/).length).toBeGreaterThan(0);expect(screen.queryByText(/Secret ingredient/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('button')).not.toBeInTheDocument();
  });


  it('shows only Preparing kitchen orders oldest first and opens complete full-screen details',async()=>{
    localStorage.setItem('pos-role','kitchen');localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[
      {id:'NEW',businessId:'harbor',createdAt:'2026-09-02T10:00:00Z',service:'Takeaway',status:'Preparing',lines:[{id:'n',menuId:'cap',name:'Cappuccino',price:32000,qty:1}],subtotal:32000,discount:0,tax:3200,total:35200},
      {id:'READY',businessId:'harbor',createdAt:'2026-09-02T08:00:00Z',service:'Delivery',status:'Ready',lines:[],subtotal:0,discount:0,tax:0,total:0},
      {id:'OLD',businessId:'harbor',createdAt:'2026-09-02T09:00:00Z',service:'Dine In',tableIds:['T01','T07'],status:'Preparing',lines:[{id:'o',menuId:'cap',name:'Cappuccino',price:32000,qty:2,modifier:'Less sweet',note:'No foam'}],subtotal:64000,discount:0,tax:6400,total:70400}
    ]}));
    await renderApp('/kitchen/dashboard');
    const cards=screen.getAllByRole('button',{name:/Open order/});expect(cards.map(x=>x.textContent)).toEqual([expect.stringContaining('OLD'),expect.stringContaining('NEW')]);expect(screen.queryByText('READY')).not.toBeInTheDocument();expect(cards[0]).toHaveTextContent('T01, T07');
    await userEvent.click(cards[0]);const dialog=screen.getByRole('dialog',{name:'Order OLD'});expect(dialog).toHaveClass('kitchen-detail');expect(dialog).toHaveTextContent('2 × Cappuccino');expect(dialog).toHaveTextContent('Less sweet');expect(dialog).toHaveTextContent('No foam');
  });

  it('marks only Preparing kitchen orders Ready safely',async()=>{
    localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');await userEvent.click(screen.getByRole('button',{name:/Open order S-104/}));await userEvent.click(screen.getByRole('button',{name:'Mark Ready'}));
    const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')!);expect(saved.orders.find((o:{id:string})=>o.id==='S-104').status).toBe('Ready');expect(screen.queryByText('S-104')).not.toBeInTheDocument();
  });

  it('persists kitchen availability through the active session menu and restores New Order immediately',async()=>{
    localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');const u=userEvent.setup();const row=screen.getByText('Cappuccino').closest<HTMLElement>('.kitchen-menu')!;
    await u.click(within(row).getByRole('button',{name:'Set low'}));expect(row).toHaveTextContent('Low');cleanup();localStorage.setItem('pos-role','cashier');await renderApp('/cashier/order');expect(screen.getByRole('button',{name:/Cappuccino/i})).toHaveTextContent('Low');
    cleanup();localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');const restored=screen.getByText('Cappuccino').closest<HTMLElement>('.kitchen-menu')!;await u.click(within(restored).getByRole('button',{name:'Set sold out'}));cleanup();localStorage.setItem('pos-role','cashier');await renderApp('/cashier/order');expect(screen.getByRole('button',{name:/Cappuccino.*Unavailable/i})).toHaveAttribute('aria-disabled','true');
    cleanup();localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');await u.click(within(screen.getByText('Cappuccino').closest<HTMLElement>('.kitchen-menu')!).getByRole('button',{name:'Restore available'}));expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).menus.find((m:{id:string})=>m.id==='cap').availability).toBe('available');
  });

  it('keeps checkout, admin, and expense controls out of kitchen',async()=>{localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');expect(screen.queryByText('Checkout')).not.toBeInTheDocument();expect(screen.queryByRole('link',{name:/Expenses|New order|Admin/i})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:/Record expense|Create menu/i})).not.toBeInTheDocument()});
  it('imports editable menu drafts from photos only after explicit save',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();await u.click(screen.getByRole('button',{name:'Import from photos'}));const file=new File([new Uint8Array([137,80,78,71,13,10,26,10])],'menu.png',{type:'image/png'});await u.upload(screen.getByLabelText('Menu photos'),file);await u.click(screen.getByRole('button',{name:'Read photos'}));expect(await screen.findByDisplayValue('Photo Kopi')).toBeInTheDocument();expect(screen.queryByText('Photo Kopi',{selector:'.planning-grid h3'})).not.toBeInTheDocument();expect(screen.getByText(/already exists/i)).toBeInTheDocument();await u.click(screen.getByRole('button',{name:'Remove imported item 2'}));await u.clear(screen.getByLabelText('Imported item 1 price'));expect(screen.getByRole('button',{name:'Save 1 menu item'})).toBeDisabled();await u.type(screen.getByLabelText('Imported item 1 price'),'37000');await u.click(screen.getByRole('button',{name:'Add item'}));expect(screen.getByLabelText('Include imported item 2')).not.toBeChecked();await u.click(screen.getByRole('button',{name:'Save 1 menu item'}));expect(await screen.findByText('Photo Kopi',{selector:'.planning-grid h3'})).toBeInTheDocument();const calls=fetchMock.mock.calls.filter(([input,options])=>String(input).includes('/api/menu?')&&options?.method==='POST');expect(calls).toHaveLength(1);expect(JSON.parse(String(calls[0][1]?.body))[0].price).toBe(37000);
  });

  it('rejects unsupported photos locally and preserves reviewed edits when save fails',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();await u.click(screen.getByRole('button',{name:'Import from photos'}));fireEvent.change(screen.getByLabelText('Menu photos'),{target:{files:[new File(['x'],'menu.txt',{type:'text/plain'})]}});expect(screen.getByRole('alert')).toHaveTextContent('JPEG, PNG, or WebP');expect(fetchMock.mock.calls.some(([input])=>String(input).includes('/api/ai/menu-parsing'))).toBe(false);fireEvent.change(screen.getByLabelText('Menu photos'),{target:{files:{0:new File(['x'],'menu.png',{type:'image/png'}),length:1,item:(index:number)=>index===0?new File(['x'],'menu.png',{type:'image/png'}):null}}});await u.click(screen.getByRole('button',{name:'Read photos'}));await screen.findByDisplayValue('Photo Kopi');await u.click(screen.getByRole('button',{name:'Remove imported item 2'}));await u.clear(screen.getByLabelText('Imported item 1 name'));await u.type(screen.getByLabelText('Imported item 1 name'),'Edited Kopi');menuImportError='Duplicate menu name.';await u.click(screen.getByRole('button',{name:'Save 1 menu item'}));expect(await screen.findByRole('alert')).toHaveTextContent('Duplicate menu name.');expect(screen.getByDisplayValue('Edited Kopi')).toBeInTheDocument();expect(screen.queryByText('Edited Kopi',{selector:'.planning-grid h3'})).not.toBeInTheDocument();
  });

  it('shows the same 30-day sold-menu chart above catalog tabs and on revenue',async()=>{
    const old=new Date();old.setDate(old.getDate()-20);localStorage.setItem('pos-role','admin');localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'chart-order',businessId:'harbor',createdAt:new Date().toISOString(),service:'Takeaway',status:'Completed',payment:'Cash',lines:[{id:'chart-line',menuId:'cap',name:'Cappuccino',price:30000,qty:2}],subtotal:60000,discount:0,tax:6000,total:66000},{id:'old-chart-order',businessId:'harbor',createdAt:old.toISOString(),service:'Takeaway',status:'Completed',payment:'Cash',lines:[{id:'old-chart-line',menuId:'cross',name:'Butter croissant',price:22000,qty:1}],subtotal:22000,discount:0,tax:2200,total:24200}]}));
    await renderApp('/admin/menu');const chart=await screen.findByRole('img',{name:/sold menu revenue for the last 30 days/i});expect(chart).toHaveTextContent('Cappuccino');expect(chart.compareDocumentPosition(screen.getByRole('tablist'))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();await renderApp('/admin/revenue');const trend=screen.getByRole('list',{name:/Revenue by day/}),sold=await screen.findByRole('img',{name:/sold menu revenue for the selected period/i});expect(trend.compareDocumentPosition(sold)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(sold).toHaveTextContent('Cappuccino');expect(sold).not.toHaveTextContent('Butter croissant');await userEvent.click(screen.getByRole('button',{name:'Last 30 days'}));const monthlyTrend=screen.getByRole('list',{name:/Revenue by day/});expect(monthlyTrend.parentElement).toHaveClass('bar-chart-scroll');const dailyRevenue=within(monthlyTrend).getAllByRole('listitem');expect(dailyRevenue).toHaveLength(30);dailyRevenue.forEach(item=>expect(item).toHaveAccessibleName(/^\d{1,2} \w+ · Rp/));expect(within(monthlyTrend).queryByRole('img')).not.toBeInTheDocument();expect(screen.getByRole('img',{name:/sold menu revenue for the selected period/i})).toHaveTextContent('Butter croissant');
  });

  it('creates a bundle, shows its composition, sells at its custom price, and snapshots the sale',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();
    await u.click(screen.getByRole('tab',{name:/Bundles/}));await u.click(screen.getByRole('button',{name:'Create bundle'}));
    await u.type(screen.getByLabelText('Menu name'),'Coffee Pair');await u.type(screen.getByLabelText('Description'),'Coffee and pastry');await u.type(screen.getByLabelText('Category'),'Bundles');await u.type(screen.getByLabelText('Bundle price'),'50000');
    await u.click(screen.getByRole('button',{name:'Add component'}));await u.selectOptions(screen.getByLabelText('Component 1 menu'),'cap');await u.clear(screen.getByLabelText('Component 1 quantity'));await u.type(screen.getByLabelText('Component 1 quantity'),'1');
    await u.click(screen.getByRole('button',{name:'Add component'}));await u.selectOptions(screen.getByLabelText('Component 2 menu'),'cross');await u.clear(screen.getByLabelText('Component 2 quantity'));await u.type(screen.getByLabelText('Component 2 quantity'),'2');await u.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Create bundle'}));
    expect(screen.getByText('Coffee Pair').closest<HTMLElement>('.card')).toHaveTextContent('1 × Cappuccino, 2 × Butter croissant');
    cleanup();await renderApp('/cashier/order');await u.click(screen.getByRole('button',{name:/Coffee Pair/i}));await u.click(screen.getByRole('button',{name:/Add to order/}));await u.click(screen.getByRole('button',{name:/^T01/}));expect(screen.getByText(/55\.000/,{selector:'.grand b'})).toBeInTheDocument();await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);await u.type(screen.getByLabelText('Cash received'),'60000');await u.click(screen.getByRole('button',{name:'Complete cash payment'}));
    const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')!);expect(saved.orders[0].lines[0]).toMatchObject({name:'Coffee Pair',price:50000});saved.menus.find((m:{name:string})=>m.name==='Coffee Pair').name='Changed';expect(saved.orders[0].lines[0]).toMatchObject({name:'Coffee Pair',price:50000});
  });

  it('surfaces bundles whose components were archived and prevents selling them',async()=>{
    const menus=[{id:'a',kind:'item',name:'A',category:'Food',price:10000,cost:0,available:true,icon:'A',archived:true,currentVersion:1,availability:'available',versions:[{version:1,name:'A',description:'A desc',category:'Food',ingredients:[],price:10000,createdAt:'now'}]},{id:'b',kind:'item',name:'B',category:'Food',price:10000,cost:0,available:true,icon:'B',archived:false,currentVersion:1,availability:'available',versions:[{version:1,name:'B',description:'B desc',category:'Food',ingredients:[],price:10000,createdAt:'now'}]},{id:'set',kind:'bundle',name:'Set',category:'Bundles',price:15000,cost:0,available:true,icon:'◇',archived:false,currentVersion:1,availability:'available',versions:[{version:1,name:'Set',description:'Set desc',category:'Bundles',ingredients:[],components:[{menuId:'a',quantity:1},{menuId:'b',quantity:1}],price:15000,createdAt:'now'}]}];localStorage.setItem('light-pos-demo-v1',JSON.stringify({menus}));
    await renderApp('/cashier/order');const set=screen.getByRole('button',{name:/Set.*Unavailable/i});expect(set).toHaveAttribute('aria-disabled','true');fireEvent.click(set);expect(screen.queryByText('Set',{selector:'.cart-line strong'})).not.toBeInTheDocument();fireEvent.keyDown(set,{key:'Enter',shiftKey:true});expect(screen.getByRole('dialog')).toHaveTextContent('Composition unavailable');expect(screen.getByRole('dialog')).toHaveTextContent('1 × A');
  });
  it('creates and version-edits menu variations with free and paid options',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'Add menu'}));await u.type(screen.getByLabelText('Menu name'),'Mocha');await u.type(screen.getByLabelText('Description'),'Chocolate coffee');await u.type(screen.getByLabelText('Category'),'Coffee');await u.type(screen.getByLabelText('Price'),'40000');
    await u.click(screen.getByRole('button',{name:'Add variation group'}));await u.type(screen.getByLabelText('Variation group 1 name'),'Sweetness');await u.click(screen.getByRole('button',{name:'Add option to Sweetness'}));await u.type(screen.getByLabelText('Sweetness option 1 name'),'Less sugar');await u.click(screen.getByRole('button',{name:'Add option to Sweetness'}));await u.type(screen.getByLabelText('Sweetness option 2 name'),'Extra shot');await u.type(screen.getByLabelText('Sweetness option 2 price'),'7000');await u.click(screen.getByRole('checkbox',{name:'Require Sweetness'}));await u.click(screen.getByRole('button',{name:'Create menu'}));
    const row=screen.getByText('Mocha').closest<HTMLElement>('.card')!;expect(row).toHaveTextContent('Sweetness: Less sugar, Extra shot +');await u.click(within(row).getByRole('button',{name:'Edit'}));expect(screen.getByLabelText('Variation group 1 name')).toHaveValue('Sweetness');await u.click(screen.getByRole('button',{name:'Save'}));const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')!);expect(saved.menus.find((m:{name:string})=>m.name==='Mocha').versions[1].variations[0]).toMatchObject({name:'Sweetness',required:true,options:[{name:'Less sugar',priceDelta:0},{name:'Extra shot',priceDelta:7000}]});
  });

  it('removes variation options and groups from the draft',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();const row=screen.getByText('Cappuccino').closest<HTMLElement>('.card')!;await u.click(within(row).getByRole('button',{name:'Edit'}));expect(screen.getAllByRole('button',{name:/Remove Sweetness option/})).toHaveLength(2);await u.click(screen.getByRole('button',{name:'Remove Sweetness option 1'}));expect(screen.getAllByRole('button',{name:/Remove Sweetness option/})).toHaveLength(1);expect(screen.getAllByRole('button',{name:/Remove (Sweetness|Coffee)$/})).toHaveLength(2);await u.click(screen.getByRole('button',{name:'Remove Sweetness'}));expect(screen.getAllByRole('button',{name:/Remove (Sweetness|Coffee)$/})).toHaveLength(1);
  });

  it('customizes every available item with notes and edits through the same fields',async()=>{
    await renderApp('/cashier/order');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));const dialog=screen.getByRole('dialog',{name:'Customize Cappuccino'});expect(screen.queryByText('Cappuccino',{selector:'.cart-line strong'})).not.toBeInTheDocument();
    await u.click(within(dialog).getByRole('radio',{name:/Less sugar.*Free/}));await u.click(within(dialog).getByRole('radio',{name:/1 extra shot.*7\.000/}));await u.click(within(dialog).getByRole('button',{name:'Increase quantity'}));await u.type(within(dialog).getByLabelText('Notes'),'No foam');expect(within(dialog).getByRole('button',{name:/Add to order/})).toHaveTextContent(/78\.000/);await u.click(within(dialog).getByRole('button',{name:/Add to order/}));
    const line=screen.getByText('Cappuccino',{selector:'.cart-line strong'}).closest<HTMLElement>('.cart-line')!;expect(line).toHaveTextContent('Less sugar · 1 extra shot · No foam');expect(line).toHaveTextContent(/78\.000/);await u.click(line.querySelector<HTMLButtonElement>('.line-name')!);
    const edit=screen.getByRole('dialog',{name:'Customize Cappuccino'});expect(within(edit).getByRole('radio',{name:/Less sugar.*Free/})).toBeChecked();expect(within(edit).getByRole('radio',{name:/1 extra shot.*7\.000/})).toBeChecked();expect(within(edit).getByText('2')).toBeInTheDocument();expect(within(edit).getByLabelText('Notes')).toHaveValue('No foam');await u.click(within(edit).getByRole('button',{name:'Decrease quantity'}));await u.clear(within(edit).getByLabelText('Notes'));await u.type(within(edit).getByLabelText('Notes'),'Oat cup');await u.click(within(edit).getByRole('button',{name:/Save changes/}));expect(line).toHaveTextContent('Less sugar · 1 extra shot · Oat cup');expect(line).toHaveTextContent(/39\.000/);
    await u.click(screen.getByRole('button',{name:/Long black/i}));expect(screen.getByRole('dialog',{name:'Customize Long black'})).toBeInTheDocument();expect(screen.queryByText('Long black',{selector:'.cart-line strong'})).not.toBeInTheDocument();await u.type(screen.getByLabelText('Notes'),'Extra hot');await u.click(screen.getByRole('button',{name:/Add to order/}));expect(screen.getByText('Long black',{selector:'.cart-line strong'}).closest<HTMLElement>('.cart-line')).toHaveTextContent('Extra hot');
  });

  it('renders snapshotted variations in kitchen and order history',async()=>{
    const lines=[{id:'custom',menuId:'cap',name:'Cappuccino',basePrice:32000,price:39000,qty:1,variations:[{groupId:'sweetness',groupName:'Sweetness',optionId:'less',optionName:'Less sugar',priceDelta:0},{groupId:'coffee',groupName:'Coffee',optionId:'extra',optionName:'1 extra shot',priceDelta:7000}],note:'No foam'}];localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'SNAP',businessId:'harbor',createdAt:new Date().toISOString(),service:'Takeaway',status:'Preparing',lines,subtotal:39000,discount:0,tax:3900,total:42900}]}));
    localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');expect(screen.getByRole('button',{name:'Open order SNAP'})).toHaveTextContent('Less sugar · 1 extra shot · No foam');await userEvent.click(screen.getByRole('button',{name:'Open order SNAP'}));expect(screen.getByRole('dialog')).toHaveTextContent('Less sugar · 1 extra shot');cleanup();localStorage.setItem('pos-role','cashier');
    await renderApp('/orders');await userEvent.click(screen.getByText('SNAP'));expect(screen.getByRole('dialog')).toHaveTextContent('Less sugar · 1 extra shot');expect(screen.getByRole('dialog')).toHaveTextContent('No foam');
  });

  it('adds multiple products without reopening the product form',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'Add menu'}));
    for(const [name,description,price] of [['Espresso','Single shot','24000'],['Iced tea','Cold brewed tea','18000']]){
      await u.type(screen.getByLabelText('Menu name'),name);await u.type(screen.getByLabelText('Description'),description);await u.type(screen.getByLabelText('Category'),'Drinks');await u.type(screen.getByLabelText('Price'),price);
      await u.click(screen.getByRole('button',{name:name==='Espresso'?'Create & add another':'Create menu'}));
      if(name==='Espresso')await waitFor(()=>expect(fetchMock.mock.calls.filter(([,options])=>options?.method==='PUT')).toHaveLength(1));
    }
    expect(screen.queryByRole('dialog',{name:'Add menu'})).not.toBeInTheDocument();
    await waitFor(()=>expect(fetchMock.mock.calls.filter(([,options])=>options?.method==='PUT')).toHaveLength(2));
    const requests=fetchMock.mock.calls.filter(([,options])=>options?.method==='PUT').map(([,options])=>JSON.parse(String(options?.body)).data.menus.at(-1).name);expect(requests).toEqual(['Espresso','Iced tea']);
  });

  it('creates and version-edits persisted menus with hidden ingredients by default',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'Add menu'}));
    await u.type(screen.getByLabelText('Menu name'),'Mocha');await u.type(screen.getByLabelText('Description'),'Chocolate coffee');await u.type(screen.getByLabelText('Category'),'Coffee');await u.type(screen.getByLabelText('Price'),'40000');
    await u.click(screen.getByRole('button',{name:'Add ingredient'}));await u.type(screen.getByLabelText('Ingredient 1 name'),'Cocoa');
    expect(screen.getByRole('checkbox',{name:'Hide ingredient 1'})).toBeChecked();await u.click(screen.getByRole('button',{name:'Create menu'}));
    const row=screen.getByText('Mocha').closest<HTMLElement>('.card')!;expect(row).toHaveTextContent('Version 1');await u.click(within(row).getByRole('button',{name:'Edit'}));
    await u.clear(screen.getByLabelText('Price'));await u.type(screen.getByLabelText('Price'),'42000');await u.click(screen.getByRole('button',{name:'Save'}));
    expect(screen.getByText('Mocha').closest<HTMLElement>('.card')).toHaveTextContent('Versions: v1, v2');
  });

  it('filters catalog history and confirms archival without changing order snapshots',async()=>{
    const version=(version:number,name:string,createdAt:string)=>({version,name,description:`${name} description`,category:'Coffee',price:32000,createdAt,ingredients:[{id:'milk',name:'Milk',quantity:150,unit:'ml',hidden:false}]});const menus=[{id:'cap',kind:'item',name:'Cappuccino',category:'Coffee',price:32000,cost:0,available:true,icon:'C',archived:false,currentVersion:2,availability:'available',versions:[version(1,'Old Cappuccino','2026-09-01T00:00:00Z'),version(2,'Cappuccino','2026-09-02T00:00:00Z')]},{id:'black',kind:'item',name:'Long black',category:'Coffee',price:28000,cost:0,available:true,icon:'B',archived:false,currentVersion:1,availability:'available',versions:[{...version(1,'Long black','2026-09-02T00:00:00Z'),price:28000}]},{id:'tea',kind:'item',name:'Archived tea',category:'Tea',price:30000,cost:0,available:true,icon:'T',archived:true,currentVersion:1,availability:'available',versions:[{...version(1,'Archived tea','2026-09-02T00:00:00Z'),category:'Tea',price:30000}]}];
    localStorage.setItem('pos-role','admin');localStorage.setItem('light-pos-demo-v1',JSON.stringify({menus}));await renderApp('/admin/menu');const u=userEvent.setup();const row=screen.getByText('Cappuccino').closest<HTMLElement>('.card')!;
    expect(screen.getByRole('button',{name:'Active'})).toHaveAttribute('aria-pressed','true');expect(screen.queryByText('Archived tea')).not.toBeInTheDocument();expect(within(row).queryByRole('button',{name:/version/i})).not.toBeInTheDocument();
    await u.click(screen.getByText('Cappuccino',{selector:'h3'}));const history=screen.getByRole('dialog',{name:'Cappuccino history'});expect(within(history).getAllByRole('heading',{level:3}).map(x=>x.textContent)).toEqual(['Version 2','Version 1']);expect(history).toHaveTextContent('Milk');await u.click(within(history).getByRole('button',{name:'Close dialog'}));
    await u.click(within(row).getByRole('button',{name:'Archive'}));const confirm=screen.getByRole('dialog',{name:'Archive Cappuccino?'});expect(confirm).toHaveTextContent('Cappuccino');await u.click(within(confirm).getByRole('button',{name:'Cancel'}));expect(row).toHaveTextContent('Available');
    await u.click(within(row).getByRole('button',{name:'Archive'}));await u.click(screen.getByRole('button',{name:'Archive menu'}));expect(screen.queryByText('Cappuccino',{selector:'h3'})).not.toBeInTheDocument();await u.click(screen.getByRole('button',{name:'Archived'}));expect(screen.getByText('Cappuccino',{selector:'h3'}).closest<HTMLElement>('.card')).toHaveTextContent('Archived');await u.click(screen.getByRole('button',{name:'All'}));expect(screen.getByText('Long black',{selector:'h3'})).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders.find((o:{id:string})=>o.id==='S-104').lines[0]).toMatchObject({name:'Cappuccino',price:32000});
  });

  it('uses cards for tap-to-add, long-press details, cancellation, and keyboard details without visible Details actions',async()=>{
    await renderApp('/cashier/order');vi.useFakeTimers();const card=screen.getAllByRole('button',{name:/Long black/i})[0];
    expect(screen.queryByText('Details',{selector:'button'})).not.toBeInTheDocument();fireEvent.click(card);expect(screen.getByRole('dialog',{name:'Customize Long black'})).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Close dialog'}));
    fireEvent(card,new MouseEvent('pointerdown',{bubbles:true,clientX:1,clientY:1}));fireEvent(card,new MouseEvent('pointermove',{bubbles:true,clientX:30,clientY:1}));act(()=>vi.advanceTimersByTime(700));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();fireEvent.pointerUp(card);
    fireEvent.pointerDown(card,{clientX:1,clientY:1});fireEvent.pointerCancel(card);act(()=>vi.advanceTimersByTime(700));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.pointerDown(card,{clientX:1,clientY:1});act(()=>vi.advanceTimersByTime(600));expect(screen.getByRole('dialog')).toHaveTextContent('Coffee');fireEvent.pointerUp(card);fireEvent.click(screen.getByRole('button',{name:'Close dialog'}));
    fireEvent.keyDown(screen.getAllByRole('button',{name:/Cappuccino/i})[0],{key:'Enter',shiftKey:true});expect(screen.getByRole('dialog')).toHaveTextContent('Espresso');expect(screen.getByRole('dialog')).not.toHaveTextContent('Milk');
  });
  it('gives admin reused cashier and manager routes and actions',async()=>{
    localStorage.setItem('pos-role','admin');
    localStorage.setItem('pos-role','admin');await renderApp('/admin/expenses');
    expect(screen.getByRole('heading',{name:'Expenses'})).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Add expense'})).toBeInTheDocument();
    expect(screen.getByRole('link',{name:'New order'})).toHaveAttribute('href','/admin/order');
    expect(screen.getByRole('link',{name:'Expenses'})).toHaveAttribute('href','/admin/expenses');
  });

  it('denies unauthorized routes and mutations for kitchen and display',async()=>{
    for(const role of ['kitchen','display']){
      cleanup();localStorage.setItem('pos-role',role);
      await renderApp('/admin/order-types');
      expect(screen.getByRole('heading',{name:'Access unavailable'})).toBeInTheDocument();
      expect(screen.queryByRole('button',{name:'Add order type'})).not.toBeInTheDocument();
    }
  });
  it('never escalates role from a direct unauthorized URL',async()=>{localStorage.setItem('pos-role','cashier');await renderApp('/admin/order-types');expect(screen.getByRole('heading',{name:'Access unavailable'})).toBeInTheDocument();expect(screen.queryByLabelText('Role')).not.toBeInTheDocument();expect(localStorage.getItem('pos-role')).toBe('cashier')});
  it('redirects the retired cashier dashboard to order entry with shift status',async()=>{
    await renderApp('/cashier/dashboard');
    expect(await screen.findByRole('heading',{name:'Fast order entry'})).toBeInTheDocument();
    expect(screen.getByText('Shift open')).toBeInTheDocument();
    expect(screen.queryByRole('link',{name:'Dashboard'})).not.toBeInTheDocument();
  });

  it('requires a cashier to open a shift from order entry',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({shiftSessions:[]}));
    await renderApp('/cashier/order');
    expect(screen.getByText('Shift closed')).toBeInTheDocument();
    expect(document.querySelector('.order-workspace')).toHaveAttribute('aria-disabled','true');
    const u=userEvent.setup();await u.click(screen.getByRole('button',{name:'Open shift'}));
    await u.type(screen.getByLabelText('Opening cash'),'100000');await u.click(screen.getByRole('button',{name:'Confirm open'}));
    expect(await screen.findByText('Shift open')).toBeInTheDocument();
    expect(document.querySelector('.order-workspace')).toHaveAttribute('aria-disabled','false');
  });

  it('adds a product and exposes calculated checkout total',async()=>{
    await renderApp('/cashier/order');
    const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));
    await u.click(screen.getByRole('button',{name:/Add to order/}));
    await u.click(screen.getByRole('button',{name:/^T01/}));
    expect(screen.getByText(/35\.200/, {selector:'.grand b'})).toBeInTheDocument();
    await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);
    expect(screen.getByRole('heading',{name:'Checkout'})).toBeInTheDocument();
    expect(screen.getByRole('button',{name:/QRIS/})).toBeInTheDocument();
  });

  it('shows a clear unavailable state without an add affordance',async()=>{
    await renderApp('/cashier/order');
    const unavailable=screen.getByRole('button',{name:/Banana loaf Bakery Unavailable/i});
    expect(unavailable).toHaveAttribute('aria-disabled','true');
    expect(unavailable.querySelector('.product-plus')).not.toBeInTheDocument();
  });

  it('switches role and navigates to manager overview',async()=>{
    localStorage.setItem('pos-role','manager');
    await renderApp('/manager/dashboard');
    expect(await screen.findByRole('heading',{name:'Service overview'})).toBeInTheDocument();
  });

  it('seeds configurable order types and validates trimmed case-insensitive names',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/order-types');
    const u=userEvent.setup();
    expect(screen.getByText('Dine In')).toBeInTheDocument();
    expect(screen.getByText('Takeaway')).toBeInTheDocument();
    expect(screen.getByText('Delivery')).toBeInTheDocument();
    expect(screen.queryByLabelText('Order type name')).not.toBeInTheDocument();
    await u.click(screen.getByRole('button',{name:'Add order type'}));
    expect(screen.getByRole('dialog',{name:'Add order type'})).toBeInTheDocument();
    await u.type(screen.getByLabelText('Order type name'),'  takeaway  ');
    await u.click(within(screen.getByRole('dialog',{name:'Add order type'})).getByRole('button',{name:'Add order type'}));
    expect(screen.getByRole('alert')).toHaveTextContent('unique');
    await u.clear(screen.getByLabelText('Order type name'));
    await u.type(screen.getByLabelText('Order type name'),'  Curbside  ');
    await u.click(within(screen.getByRole('dialog',{name:'Add order type'})).getByRole('button',{name:'Add order type'}));
    expect(screen.getByText('Curbside')).toBeInTheDocument();
  });

  it('enables, disables, and archives order types while preserving referenced history',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/order-types');
    const u=userEvent.setup();
    const dineIn=screen.getByText('Dine In').closest<HTMLElement>('.status-row')!;
    await u.click(within(dineIn).getByRole('button',{name:'Disable'}));
    expect(within(dineIn).getByText('Disabled')).toBeInTheDocument();
    await u.click(within(dineIn).getByRole('button',{name:'Enable'}));
    await u.click(within(dineIn).getByRole('button',{name:'Archive'}));
    expect(within(dineIn).getByText('Archived')).toBeInTheDocument();
    expect(within(dineIn).getByText(/Referenced by 1 order/)).toBeInTheDocument();
  });

  it('shows only available order types, falls back, and uses requiresTable for table UI',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orderTypes:[
      {id:'custom',name:'At Counter',enabled:true,archived:false,requiresTable:true},
      {id:'off',name:'Disabled',enabled:false,archived:false,requiresTable:false}
    ]}));
    await renderApp('/cashier/order');
    expect(screen.getByRole('button',{name:'At Counter'})).toHaveAttribute('aria-pressed','true');
    expect(screen.queryByRole('button',{name:'Disabled'})).not.toBeInTheDocument();
    expect(screen.getByRole('group',{name:'Table(s)'})).toBeInTheDocument();
  });

  it('renders duplicate configured order types only once in Current order',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orderTypes:[
      {id:'dine-in',name:'Dine In',enabled:true,archived:false,requiresTable:true},
      {id:'dine-in-copy',name:' dine in ',enabled:true,archived:false,requiresTable:true},
      {id:'takeaway',name:'Takeaway',enabled:true,archived:false,requiresTable:false}
    ]}));
    await renderApp('/cashier/order');
    const modes=within(screen.getByRole('group',{name:'Service mode'}));
    expect(modes.getAllByRole('button')).toHaveLength(2);
    expect(modes.getAllByRole('button',{name:/dine in/i})).toHaveLength(1);
  });

  it('shows an empty state when no order types are enabled',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orderTypes:[{id:'off',name:'Old',enabled:false,archived:false,requiresTable:false}]}));
    await renderApp('/cashier/order');
    expect(screen.getByText('No order types available')).toBeInTheDocument();
    expect(screen.getAllByRole('button',{name:'Review & pay'}).every(x=>(x as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText('Add an item and select an order type to hold or review this order.')).toBeVisible();
  });

  it('explains disabled hold and checkout actions until order prerequisites are complete',async()=>{
    await renderApp('/cashier/order');
    const hold=screen.getByRole('button',{name:'Hold'}),review=screen.getAllByRole('button',{name:'Review & pay'})[0];
    expect(hold).toBeDisabled();expect(review).toBeDisabled();expect(hold).toHaveAttribute('aria-describedby','order-action-help');expect(review).toHaveAttribute('aria-describedby','order-action-help');expect(screen.getByText('Add an item and select a table to hold or review this order.')).toBeVisible();
    await userEvent.click(screen.getByRole('button',{name:/Cappuccino/i}));await userEvent.click(screen.getByRole('button',{name:/Add to order/}));await userEvent.click(screen.getByRole('button',{name:/^T01/}));
    expect(hold).toBeEnabled();expect(review).toBeEnabled();expect(screen.queryByText(/to hold or review this order/i)).not.toBeInTheDocument();
  });

  it('explains disabled session QR creation and creates one after selecting a table',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/remote-orders');
    const create=screen.getByRole('button',{name:'Create session QR'});expect(create).toBeDisabled();expect(create).toHaveAttribute('aria-describedby','session-qr-help');expect(screen.getByText('Select an available table to create a session QR.')).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText('Table'),'T01');expect(create).toBeEnabled();expect(screen.queryByText('Select an available table to create a session QR.')).not.toBeInTheDocument();let finishCreate!:(response:Response)=>void;remoteSessionCreateResponse=new Promise(resolve=>{finishCreate=resolve});await userEvent.click(create);expect(create).toBeDisabled();expect(create).not.toHaveAttribute('aria-describedby');expect(screen.queryByText('Select an available table to create a session QR.')).not.toBeInTheDocument();finishCreate(json({session:{id:'remote-1',businessId:'harbor',tableId:'T01',tableName:'T01',status:'open',createdByName:'Test manager',createdAt:'2026-12-13T05:00:00.000Z',expiresAt:'2026-12-13T06:00:00.000Z',requests:[]}},201));expect(await screen.findByRole('img',{name:'Remote ordering QR for T01'})).toBeInTheDocument();
  });

  it('renders legacy service strings on historical orders',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({orders:[{id:'OLD-1',businessId:'harbor',createdAt:'2026-09-01T00:00:00Z',service:'Drive Through',status:'Completed',lines:[],subtotal:0,discount:0,tax:0,total:0}]}));
    await renderApp('/orders');
    expect(screen.getByText(/Drive Through/)).toBeInTheDocument();
  });

  it('manages persisted tables and archives referenced active tables',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/tables');
    const u=userEvent.setup();
    expect(screen.getByText('T04').closest<HTMLElement>('.status-row')).toHaveTextContent('Referenced by 1 active order');
    await u.click(screen.getByRole('button',{name:'Add table'}));
    await u.type(screen.getByLabelText('Table name'),' Patio 1 ');
    await u.type(screen.getByLabelText('Capacity'),'3');
    await u.click(within(screen.getByRole('dialog',{name:'Add table'})).getByRole('button',{name:'Add table'}));
    const patio=screen.getByText('Patio 1').closest<HTMLElement>('.status-row')!;
    expect(patio).toHaveTextContent('3 seats');
    await u.click(within(patio).getByRole('button',{name:'Edit'}));
    await u.clear(screen.getByLabelText('Edit table name'));
    await u.type(screen.getByLabelText('Edit table name'),'Patio A');
    await u.selectOptions(screen.getByLabelText('Edit table status'),'Reserved');
    await u.click(screen.getByRole('button',{name:'Save table'}));
    expect(screen.getByText('Patio A').closest<HTMLElement>('.status-row')).toHaveTextContent('Reserved');
    const referenced=screen.getByText('T04').closest<HTMLElement>('.status-row')!;
    await u.click(within(referenced).getByRole('button',{name:'Archive'}));
    expect(referenced).toHaveTextContent('Archived');
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).tables.find((t:{id:string})=>t.id==='T04').archived).toBe(true);
  });

  it.each(['admin','superadmin'] as const)('links %s from seat status to seat management',async role=>{
    localStorage.setItem('pos-role',role);await renderApp('/seats');
    expect(screen.getByRole('link',{name:'Manage seats'})).toHaveAttribute('href','/admin/tables');
  });

  it('migrates table statuses and summarizes availability by capacity',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({seatStatuses:{T01:'Occupied'}}));
    await renderApp('/seats');
    expect(screen.getByText('2 seats: 1/4 available')).toBeInTheDocument();
    expect(screen.getByText('4 seats: 1/3 available')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:/T01.*Occupied/})).toHaveTextContent('Occupied');
  });

  it('selects multiple available tables, retains selections, and persists table IDs',async()=>{
    await renderApp('/cashier/order');
    const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:/^T01/}));await u.click(screen.getByRole('button',{name:/^T07/}));
    expect(screen.getByRole('button',{name:/^T01/})).toHaveAttribute('aria-pressed','true');expect(screen.getByRole('button',{name:/^T07/})).toHaveAttribute('aria-pressed','true');expect(screen.getByRole('button',{name:/^T02/})).toBeDisabled();
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));
    await u.click(screen.getByRole('button',{name:/Add to order/}));
    await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);
    await u.type(screen.getByLabelText('Cash received'),'100000');
    await u.click(screen.getByRole('button',{name:'Complete cash payment'}));
    const order=JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders[0];
    expect(order.tableIds).toEqual(['T01','T07']);
    expect(order.table).toBeUndefined();
  });

  it('migrates legacy expenses and reuses distinct historical categories',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({expenses:[
      {id:'old',label:'Legacy ice',amount:100,date:'2026-09-01'},
      {id:'new',label:'Soap',category:'Supplies',amount:200,date:'2026-09-02',lines:[]},
      {id:'newer',label:'More soap',category:' supplies ',amount:300,date:'2026-09-03',lines:[]}
    ]}));
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    fireEvent.click(screen.getByRole('button',{name:'Add expense'}));
    const category=screen.getByLabelText('Category');
    expect(category).toHaveAttribute('list','expense-categories');
    const options=[...document.querySelectorAll<HTMLOptionElement>('#expense-categories option')];
    expect(options.map(x=>x.value)).toEqual(['Supplies']);
    expect(screen.getByText('Legacy ice').closest<HTMLElement>('.status-row')).toHaveTextContent('Uncategorized');
    const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')!);
    expect(saved.expenses[0]).toMatchObject({category:'Uncategorized',lines:[]});
  });

  it('records, validates, removes, sums, and persists one-level expense lines',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    const u=userEvent.setup();
    expect(screen.queryByLabelText('Description')).not.toBeInTheDocument();
    await u.click(screen.getByRole('button',{name:'Add expense'}));
    expect(screen.getByRole('dialog',{name:'Add expense'})).toBeInTheDocument();
    expect(screen.queryByLabelText('Amount (IDR)')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Line 1 description')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Remove line 1'})).toBeDisabled();
    await u.type(screen.getByLabelText('Description'),'Market run');
    await u.type(screen.getByLabelText('Category'),'Supplies');
    await u.type(screen.getByLabelText('Date'),'2026-09-04');
    await u.type(screen.getByLabelText('Line 1 description'),'Ice');
    await u.type(screen.getByLabelText('Line 1 quantity'),'2');
    await u.type(screen.getByLabelText('Line 1 unit'),'bags');
    await u.type(screen.getByLabelText('Line 1 amount'),'12000');
    await u.click(screen.getByRole('button',{name:'Add line'}));
    await u.type(screen.getByLabelText('Line 2 description'),'Soap');
    await u.type(screen.getByLabelText('Line 2 amount'),'8000');
    expect(screen.getByText(/Line total:.*20\.000/)).toBeInTheDocument();
    await u.click(screen.getByRole('button',{name:'Remove line 2'}));
    expect(screen.queryByLabelText('Line 2 description')).not.toBeInTheDocument();
    await u.clear(screen.getByLabelText('Line 1 amount'));
    await u.type(screen.getByLabelText('Line 1 amount'),'0');
    await u.click(screen.getByRole('button',{name:'Record expense'}));
    expect(screen.getByRole('alert')).toHaveTextContent('positive amount');
    await u.clear(screen.getByLabelText('Line 1 amount'));
    await u.type(screen.getByLabelText('Line 1 amount'),'12000');
    await u.click(screen.getByRole('button',{name:'Record expense'}));
    const row=screen.getByText('Market run').closest<HTMLElement>('.status-row')!;
    expect(row).toHaveTextContent('2026-09-04 · Supplies');
    expect(row).toHaveTextContent(/Rp\s*12\.000/);
    expect(row).not.toHaveTextContent('Recorded');
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).expenses[0]).toMatchObject({category:'Supplies',amount:12000,lines:[{description:'Ice',quantity:2,unit:'bags',amount:12000}]});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('records expense lines into inventory when the checkbox is selected',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'Add expense'}));
    await u.type(screen.getByLabelText('Description'),'Market run');
    await u.type(screen.getByLabelText('Category'),'Supplies');
    await u.type(screen.getByLabelText('Date'),'2026-09-04');
    await u.type(screen.getByLabelText('Line 1 description'),'Arabica coffee');
    await u.type(screen.getByLabelText('Line 1 quantity'),'2');
    await u.type(screen.getByLabelText('Line 1 unit'),'kg');
    await u.type(screen.getByLabelText('Line 1 amount'),'360000');
    await u.click(screen.getByLabelText('Add these line items to inventory'));
    await u.click(screen.getByRole('button',{name:'Record expense'}));
    await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')!);
    expect(saved.inventory).toEqual([expect.objectContaining({name:'Arabica coffee',quantity:2,unit:'kg',unitCost:180000})]);
    expect(saved.inventoryMovements[0]).toMatchObject({type:'receive',quantity:2,unit:'kg',note:'Expense: Market run'});
    cleanup();
    await renderApp('/manager/inventory');
    const table=await screen.findByRole('table',{name:'Inventory'});
    expect(within(table).getByText('Arabica coffee')).toBeInTheDocument();
    expect(within(table).getByText('2 kg')).toBeInTheDocument();
    expect(within(table).getByText(/Rp\s*360\.000/)).toBeInTheDocument();
  });

  it('requires a quantity and unit before recording expense lines into inventory',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'Add expense'}));
    await u.type(screen.getByLabelText('Description'),'Market run');
    await u.type(screen.getByLabelText('Category'),'Supplies');
    await u.type(screen.getByLabelText('Date'),'2026-09-04');
    await u.type(screen.getByLabelText('Line 1 description'),'Ice');
    await u.type(screen.getByLabelText('Line 1 amount'),'12000');
    await u.click(screen.getByLabelText('Add these line items to inventory'));
    await u.click(screen.getByRole('button',{name:'Record expense'}));
    expect(screen.getByRole('alert')).toHaveTextContent('quantity and unit');
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')||'{}').expenses).toBeUndefined();
  });

  it('uploads and removes a menu photo from the catalog editor',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/menu');
    const u=userEvent.setup();
    await u.click((await screen.findAllByRole('button',{name:'Edit'}))[0]);
    const dialog=screen.getByRole('dialog');
    await u.upload(within(dialog).getByLabelText('Menu photo'),new File([new Uint8Array([137,80,78,71])],'latte.png',{type:'image/png'}));
    await u.click(within(dialog).getByRole('button',{name:'Upload photo'}));
    expect(await within(dialog).findByRole('img',{name:/photo/})).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/menu-image?business=harbor'),expect.objectContaining({method:'PUT'}));
    await u.click(within(dialog).getByRole('button',{name:'Remove photo'}));
    await waitFor(()=>expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/menu-image?business=harbor'),expect.objectContaining({method:'DELETE'})));
    await waitFor(()=>expect(within(dialog).queryByRole('img',{name:/photo/})).not.toBeInTheDocument());
  });

  it('does not offer amount editing for line-backed or legacy expenses',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({expenses:[{id:'x',label:'Market',category:'Ops',amount:12000,date:'2026-09-04',lines:[{id:'l',description:'Ice',amount:12000}]},{id:'legacy',label:'Legacy',amount:100,date:'2026-09-01'}]}));
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    await userEvent.click(screen.getAllByRole('button',{name:'Edit'})[0]);
    expect(screen.getByLabelText('Amount (IDR)')).toBeDisabled();
  });

  it('expands expense records to show their lines',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({expenses:[{id:'x',label:'Market',category:'Ops',amount:12000,date:'2026-09-04',lines:[{id:'l',description:'Ice',quantity:2,unit:'bags',amount:12000}]}]}));
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    expect(screen.queryByText('2 bags')).not.toBeInTheDocument();
    const disclosure=screen.getByRole('button',{name:/Expand Market/});
    expect(disclosure).toHaveAttribute('aria-expanded','false');expect(disclosure).toHaveAttribute('aria-controls','expense-details-x');
    await userEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded','true');expect(screen.getByRole('region',{name:'Market expense details'})).toHaveAttribute('id','expense-details-x');
    expect(screen.getByText('Ice')).toBeInTheDocument();
    expect(screen.getByText('2 bags')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:/Collapse Market/}));
    expect(screen.queryByText('2 bags')).not.toBeInTheDocument();
  });

  it('moves and traps dialog focus, closes with Escape, and restores the launcher',async()=>{
    localStorage.setItem('pos-role','cashier');const u=userEvent.setup();
    await renderApp('/cashier/people');
    const launcher=screen.getByRole('button',{name:'Submit leave request'});launcher.focus();await u.click(launcher);
    const dialog=screen.getByRole('dialog',{name:'Submit leave request'}),close=screen.getByRole('button',{name:'Close dialog'}),submit=screen.getByRole('button',{name:'Submit request'});
    expect(close).toHaveFocus();submit.focus();await u.tab();expect(close).toHaveFocus();await u.tab({shift:true});expect(submit).toHaveFocus();
    await u.keyboard('{Escape}');expect(dialog).not.toBeInTheDocument();expect(launcher).toHaveFocus();
  });

  it('opens note creation in a dialog',async()=>{
    localStorage.setItem('pos-role','cashier');await renderApp('/notes');
    expect(screen.queryByLabelText('Note')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:'Add note'}));
    expect(screen.getByRole('dialog',{name:'Add note'})).toBeInTheDocument();
  });

  it('filters expenses by inclusive dates and handles invalid and empty ranges',async()=>{
    localStorage.setItem('light-pos-demo-v1',JSON.stringify({expenses:[
      {id:'a',label:'Before',category:'Ops',amount:100,date:'2026-09-01',lines:[]},
      {id:'b',label:'From edge',category:'Ops',amount:200,date:'2026-09-02',lines:[]},
      {id:'c',label:'To edge',category:'Ops',amount:300,date:'2026-09-03',lines:[]}
    ]}));
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    const u=userEvent.setup();
    await u.type(screen.getByLabelText('From'),'2026-09-02');
    await u.type(screen.getByLabelText('To'),'2026-09-03');
    expect(screen.queryByText('Before')).not.toBeInTheDocument();
    expect(screen.getByText('From edge')).toBeInTheDocument();
    expect(screen.getByText('To edge')).toBeInTheDocument();
    expect(screen.getByText('2 records · filtered')).toBeInTheDocument();
    expect(screen.getByText(/500/,{selector:'.big-stat strong'})).toBeInTheDocument();
    await u.clear(screen.getByLabelText('From'));
    await u.type(screen.getByLabelText('From'),'2026-09-04');
    expect(screen.getByRole('alert')).toHaveTextContent('From date must be on or before To date');
    expect(screen.getByText('0 records · filtered')).toBeInTheDocument();
    await u.clear(screen.getByLabelText('To'));
    await u.type(screen.getByLabelText('To'),'2026-09-05');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('0 records · filtered')).toBeInTheDocument();
    expect(screen.getByText('No expenses in this date range.')).toBeInTheDocument();
  });

  it('rejects invalid receipt images before upload',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    const fetch=vi.spyOn(globalThis,'fetch');fetch.mockClear();
    fireEvent.click(screen.getByRole('button',{name:'Add expense'}));
    fireEvent.change(screen.getByLabelText('Receipt image'),{target:{files:[new File(['text'],'receipt.txt',{type:'text/plain'})]}});
    expect(screen.getByRole('alert')).toHaveTextContent('JPEG, PNG, or WebP');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('resets expense drafts and receipt state on cancel and successful save',async()=>{
    const revoke=vi.spyOn(URL,'revokeObjectURL');localStorage.setItem('pos-role','manager');const u=userEvent.setup();await renderApp('/manager/expenses');
    await u.click(screen.getByRole('button',{name:'Add expense'}));await u.type(screen.getByLabelText('Description'),'Discard me');await u.click(screen.getByRole('button',{name:'Add line'}));await u.upload(screen.getByLabelText('Receipt image'),new File(['x'],'receipt.png',{type:'image/png'}));
    await u.click(screen.getByRole('button',{name:'Cancel'}));expect(revoke).toHaveBeenCalledWith('blob:test');await u.click(screen.getByRole('button',{name:'Add expense'}));
    expect(screen.getByLabelText('Description')).toHaveValue('');expect(screen.getByLabelText('Receipt image')).toHaveValue('');expect(screen.queryByAltText('Selected receipt preview')).not.toBeInTheDocument();expect(screen.getAllByLabelText(/Line \d+ description/)).toHaveLength(1);expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await u.type(screen.getByLabelText('Description'),'Saved');await u.type(screen.getByLabelText('Category'),'Ops');await u.type(screen.getByLabelText('Date'),'2026-09-07');await u.type(screen.getByLabelText('Line 1 description'),'Fare');await u.type(screen.getByLabelText('Line 1 amount'),'100');await u.click(screen.getByRole('button',{name:'Record expense'}));
    await u.click(screen.getByRole('button',{name:'Add expense'}));expect(screen.getByLabelText('Description')).toHaveValue('');expect(screen.getAllByLabelText(/Line \d+ description/)).toHaveLength(1);
  });

  it('ignores stale receipt results after close or a newer upload',async()=>{
    let resolveFirst!:(r:Response)=>void;let resolveThird!:(r:Response)=>void;const first=new Promise<Response>(resolve=>{resolveFirst=resolve}),third=new Promise<Response>(resolve=>{resolveThird=resolve});
    localStorage.setItem('pos-role','manager');const u=userEvent.setup();await renderApp('/manager/expenses');vi.spyOn(globalThis,'fetch').mockReturnValueOnce(first).mockResolvedValueOnce(new Response(JSON.stringify({merchant:'New',date:'2026-09-08',category:'Ops',lines:[]}))).mockReturnValueOnce(third);await u.click(screen.getByRole('button',{name:'Add expense'}));
    await u.upload(screen.getByLabelText('Receipt image'),new File(['1'],'old.png',{type:'image/png'}));await u.upload(screen.getByLabelText('Receipt image'),new File(['2'],'new.png',{type:'image/png'}));expect(await screen.findByDisplayValue('New')).toBeInTheDocument();resolveFirst(new Response(JSON.stringify({merchant:'Old',date:'2026-09-01',category:'Old',lines:[]})));await waitFor(()=>expect(screen.getByLabelText('Description')).toHaveValue('New'));
    await u.upload(screen.getByLabelText('Receipt image'),new File(['3'],'close.png',{type:'image/png'}));await u.click(screen.getByRole('button',{name:'Cancel'}));resolveThird(new Response(JSON.stringify({merchant:'Closed',date:'2026-09-01',category:'Old',lines:[]})));await u.click(screen.getByRole('button',{name:'Add expense'}));await waitFor(()=>expect(screen.getByLabelText('Description')).toHaveValue(''));
  });

  it('shows malformed receipt errors and retries the same image',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    const fetch=vi.spyOn(globalThis,'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({merchant:'Shop',lines:'bad'}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify({merchant:'Shop',date:'2026-09-05',category:'Supplies',lines:[]}),{status:200}));
    await userEvent.click(screen.getByRole('button',{name:'Add expense'}));
    await userEvent.upload(screen.getByLabelText('Receipt image'),new File(['image'],'receipt.png',{type:'image/png'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid receipt data');
    await userEvent.click(screen.getByRole('button',{name:'Retry receipt'}));
    expect(await screen.findByDisplayValue('Shop')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('recovers from a receipt network error and prefills editable fields without saving',async()=>{
    localStorage.setItem('pos-role','manager');await renderApp('/manager/expenses');
    vi.spyOn(globalThis,'fetch')
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify({merchant:'Harbor Market',date:'2026-09-06',category:'Supplies',lines:[{description:'Ice',quantity:2,unit:'bags',amount:12000}]}),{status:200}));
    await userEvent.click(screen.getByRole('button',{name:'Add expense'}));
    await userEvent.upload(screen.getByLabelText('Receipt image'),new File(['image'],'receipt.jpg',{type:'image/jpeg'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be parsed');
    await userEvent.click(screen.getByRole('button',{name:'Retry receipt'}));
    expect(await screen.findByDisplayValue('Harbor Market')).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-09-06');
    expect(screen.getByLabelText('Line 1 description')).toHaveValue('Ice');
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')||'{}').expenses).toBeUndefined();
    await userEvent.clear(screen.getByLabelText('Description'));
    await userEvent.type(screen.getByLabelText('Description'),'Edited market run');
    await userEvent.clear(screen.getByLabelText('Line 1 amount'));
    await userEvent.type(screen.getByLabelText('Line 1 amount'),'13000');
    await userEvent.click(screen.getByRole('button',{name:'Record expense'}));
    expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).expenses[0]).toMatchObject({label:'Edited market run',amount:13000,lines:[{description:'Ice',amount:13000}]});
    expect(localStorage.getItem('light-pos-demo-v1')).not.toContain('receipt.jpg');
  });

  it('uses one native-validating form for experiment editing and saves valid submission',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/experiments');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'New experiment'}));
    const name=screen.getByLabelText('Experiment name'),save=screen.getByRole('button',{name:'Save experiment'}),form=name.closest('form');
    expect(name).toBeRequired();expect(form).not.toBeNull();expect(save).toHaveAttribute('type','submit');expect(form).toContainElement(save);
    await u.click(save);expect(screen.getByRole('dialog')).toBeInTheDocument();expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')||'{}').experiments).toBeUndefined();
    await u.type(name,'Weekend test');fireEvent.submit(form!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();await waitFor(()=>expect(JSON.parse(localStorage.getItem('light-pos-demo-v1')!).experiments.at(-1).name).toBe('Weekend test'));
  });

  it('creates a coupon with governed reason',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/coupons');
    const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:'Add coupon'}));
    await u.type(screen.getByLabelText('Code'),'welcome');
    await u.type(screen.getByLabelText('Value'),'12');
    await u.selectOptions(screen.getByLabelText('Reason'),'Review incentive');
    await u.click(screen.getByRole('button',{name:'Create coupon'}));
    expect(screen.getByText('WELCOME')).toBeInTheDocument();
  });
});

describe('authenticated store workflows',()=>{
  it('signs in and loads the authenticated workspace',async()=>{
    authenticated=false;localStorage.setItem('pos-role','manager');await renderApp('/');const u=userEvent.setup();
    expect(screen.getByRole('heading',{name:'Sign in to your workspace'})).toBeInTheDocument();
    await u.type(screen.getByLabelText('Username'),'manager');await u.type(screen.getByLabelText('Password'),'light-pos-demo');await u.click(screen.getByRole('button',{name:'Sign in'}));
    expect(await screen.findByRole('heading',{name:'Service overview'})).toBeInTheDocument();expect(screen.getByText('Test manager')).toBeInTheDocument();
  });

  it('has no role selector and denies a cashier admin deep link',async()=>{
    localStorage.setItem('pos-role','cashier');await renderApp('/admin/order-types');
    expect(screen.queryByLabelText('Role')).not.toBeInTheDocument();expect(screen.getByRole('heading',{name:'Access unavailable'})).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Add order type'})).not.toBeInTheDocument();
  });

  it('shows only display navigation for an authenticated display account',async()=>{
    localStorage.setItem('pos-role','display');await renderApp('/display/dashboard');expect(screen.queryByRole('navigation')).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:/Sign out/})).not.toBeInTheDocument();expect(screen.getByRole('heading',{name:'Menu display'})).toBeInTheDocument();
  });

  it('persists state through revisioned CSRF PUTs and server-backed remounts',async()=>{
    localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');const row=screen.getByText('Cappuccino').closest<HTMLElement>('.kitchen-menu')!;
    await userEvent.click(within(row).getByRole('button',{name:'Set low'}));await waitFor(()=>expect(fetchMock).toHaveBeenCalledWith('/projects/light-pos/api/state',expect.objectContaining({method:'PUT',headers:expect.objectContaining({'x-csrf-token':'test-csrf'}),body:expect.stringContaining('"revision":1')})));
    localStorage.removeItem('light-pos-demo-v1');cleanup();await renderApp('/kitchen/dashboard');expect(screen.getByText('Cappuccino').closest<HTMLElement>('.kitchen-menu')).toHaveTextContent('Low');
  });

  it('restores the latest server state after a revision conflict',async()=>{
    localStorage.setItem('pos-role','kitchen');await renderApp('/kitchen/dashboard');conflict=structuredClone(serverState!);conflict.menus=conflict.menus.map(menu=>menu.id==='cap'?{...menu,availability:'sold-out'}:menu);
    const row=screen.getByText('Cappuccino').closest<HTMLElement>('.kitchen-menu')!;await userEvent.click(within(row).getByRole('button',{name:'Set low'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Another user changed this data');await waitFor(()=>expect(row).toHaveTextContent('Sold out'));
  });

  it('holds an order on its table and records cash tender with change',async()=>{
    await renderApp('/cashier/order');const u=userEvent.setup();
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));await u.click(screen.getByRole('button',{name:/Add to order/}));await u.click(screen.getByRole('button',{name:/^T01/}));
    await u.click(screen.getByRole('button',{name:'Hold'}));
    await waitFor(()=>expect(serverState?.tables.find(t=>t.id==='T01')?.status).toBe('Occupied'));
    expect(serverState?.orders[0]).toMatchObject({status:'Held'});
    cleanup();serverState=undefined;localStorage.removeItem('light-pos-demo-v1');
    await renderApp('/cashier/order');
    await u.click(screen.getByRole('button',{name:/Cappuccino/i}));await u.click(screen.getByRole('button',{name:/Add to order/}));await u.click(screen.getByRole('button',{name:/^T07/}));
    await u.click(screen.getAllByRole('button',{name:'Review & pay'})[0]);
    await u.type(screen.getByLabelText('Cash received'),'100000');
    expect(screen.getByText('Change due').parentElement).toHaveTextContent(/64\.800/);
    await u.click(screen.getByRole('button',{name:'Complete cash payment'}));
    const saved=JSON.parse(localStorage.getItem('light-pos-demo-v1')!).orders[0];
    expect(saved).toMatchObject({payment:'Cash',tendered:100000,change:64800});
    expect(saved.cashierId).toBe('test-cashier');
  });

  it('counts coupon redemptions numerically and exposes the menu lab route',async()=>{
    localStorage.setItem('pos-role','admin');await renderApp('/admin/coupons');
    expect(screen.queryByText(/\{s\.data\.orders/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/used \d+×/).length).toBeGreaterThan(0);
    cleanup();await renderApp('/admin/menu-lab');
    expect(await screen.findByRole('heading',{name:'Menu planning lab'})).toBeInTheDocument();
  });

  it('blocks order entry in the aggregate business view',async()=>{
    localStorage.setItem('pos-role','superadmin');localStorage.setItem('pos-business','all');
    await renderApp('/admin/order');
    expect(screen.getByText('Choose a business to start an order')).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:/Cappuccino/i})).not.toBeInTheDocument();
  });

  it('counts active reservations and manages them in an accessible table dialog',async()=>{
    const base={businessId:'harbor',tableId:'T01',tableName:'T01',phone:'+62 812 3456 7890',notes:'Window',createdBy:'test-cashier',createdByName:'Test cashier',createdAt:'2026-12-27T08:00:00.000Z',updatedBy:'test-cashier',updatedByName:'Test cashier',updatedAt:'2026-12-27T08:00:00.000Z'};
    reservationFixtures=[{...base,id:'r-upcoming',customerName:'Rina',status:'Upcoming',reservedFor:'2026-12-28T12:00:00.000Z'},{...base,id:'r-seated',customerName:'Budi',status:'Seated',reservedFor:'2026-12-27T10:00:00.000Z'},{...base,id:'r-done',customerName:'Sari',status:'Completed',reservedFor:'2026-12-26T10:00:00.000Z'}];
    await renderApp('/cashier/order');
    const banner=await screen.findByRole('button',{name:'Reservations, 2 active'});expect(banner).toHaveTextContent('Upcoming and seated');
    await userEvent.click(banner);const dialog=screen.getByRole('dialog',{name:'Reservations'}),table=within(dialog).getByRole('table',{name:'Reservations'});
    expect(within(table).getByText('Rina')).toBeInTheDocument();expect(within(table).getByText('Budi')).toBeInTheDocument();expect(within(table).getByText('Completed')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button',{name:'Seat Rina'}));await waitFor(()=>expect(reservationFixtures.find(row=>row.id==='r-upcoming')?.status).toBe('Seated'));expect(within(table).getAllByText('Seated')).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button',{name:'New reservation'}));const form=within(dialog).getByRole('form',{name:'Reservation details'});
    fireEvent.change(within(form).getByLabelText('Date & time'),{target:{value:'2026-12-29T18:30'}});await userEvent.selectOptions(within(form).getByLabelText('Table'),'T02');await userEvent.type(within(form).getByLabelText('Customer name'),'Dewi');await userEvent.type(within(form).getByLabelText('Phone (optional)'),'+62 811 2222');await userEvent.type(within(form).getByLabelText('Notes'),'Birthday');await userEvent.click(within(form).getByRole('button',{name:'Create reservation'}));
    await waitFor(()=>expect(reservationFixtures.some(row=>row.customerName==='Dewi')).toBe(true));expect(await within(table).findByText('Dewi')).toBeInTheDocument();
  });

  it('exposes reservation history and navigation by capability while denying kitchen',async()=>{
    const reservation:ReservationFixture={id:'r-1',businessId:'harbor',tableId:'T01',tableName:'T01',reservedFor:'2026-12-28T12:00:00.000Z',customerName:'Rina',phone:'',notes:'',status:'Seated',createdBy:'test-cashier',createdByName:'Test cashier',createdAt:'2026-12-27T08:00:00.000Z',updatedBy:'test-cashier',updatedByName:'Test cashier',updatedAt:'2026-12-27T08:00:00.000Z'};
    reservationLedger=[{id:'e-1',reservationId:'r-1',businessId:'harbor',actorId:'test-cashier',actorName:'Test cashier',actorUsername:'cashier',actorRole:'cashier',action:'create',createdAt:'2026-12-27T08:00:00.000Z',before:null,after:reservation}];
    await renderApp('/reservations');expect(await screen.findByRole('heading',{name:'Reservation history'})).toBeInTheDocument();const history=screen.getByRole('table',{name:'Reservation history'});expect(within(history).getByText('Rina')).toBeInTheDocument();expect(within(history).getByText('Create')).toBeInTheDocument();expect(within(history).getByText('Test cashier')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:'Open navigation'}));expect(within(screen.getByRole('dialog',{name:'Navigation'})).getByRole('link',{name:'Reservations'})).toBeInTheDocument();
    cleanup();localStorage.setItem('pos-role','kitchen');await renderApp('/reservations');expect(screen.getByRole('heading',{name:'Access unavailable'})).toBeInTheDocument();expect(screen.queryByRole('link',{name:'Reservations'})).not.toBeInTheDocument();
    cleanup();localStorage.setItem('pos-role','kitchen');localStorage.setItem('pos-admin-profile','reservations-only');await renderApp('/reservations');expect(await screen.findByRole('heading',{name:'Reservation history'})).toBeInTheDocument();
  });
});
