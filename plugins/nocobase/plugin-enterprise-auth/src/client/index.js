/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
(function(factory){
  if(typeof define==='function'&&define.amd)define('@latticedx/plugin-enterprise-auth',['@nocobase/client','react','antd','@nocobase/plugin-auth'],factory);
  else if(typeof module==='object'&&module.exports)module.exports=factory(require('@nocobase/client'),require('react'),require('antd'),require('@nocobase/plugin-auth/client'));
})(function(client,React,antd,authModule){
  'use strict';
  const h=React.createElement,TYPE='lattice-keycloak',SIGN_OUT_WRAPPED=Symbol('ldxEnterpriseSignOutWrapped');
  function readAuthQueryParams(search){
    const params=new URLSearchParams(search||'');
    let local=params.get('local');
    let enterpriseError=params.get('enterpriseError');
    let redirect=params.get('redirect');
    for(let depth=0;depth<3&&redirect&&(local==null||enterpriseError==null);depth+=1){
      let candidate=String(redirect).trim();
      for(let i=0;i<2;i+=1){
        if(candidate.includes('?'))break;
        try{
          const decoded=decodeURIComponent(candidate);
          if(decoded===candidate)break;
          candidate=decoded;
        }catch{break;}
      }
      const qIndex=candidate.indexOf('?');
      if(qIndex===-1)break;
      const hashIndex=candidate.indexOf('#',qIndex);
      const rawQuery=hashIndex===-1?candidate.slice(qIndex+1):candidate.slice(qIndex+1,hashIndex);
      const nested=new URLSearchParams(rawQuery);
      if(local==null)local=nested.get('local');
      if(enterpriseError==null)enterpriseError=nested.get('enterpriseError');
      redirect=nested.get('redirect');
    }
    return {isLocal:local==='1',enterpriseError:enterpriseError||null};
  }
  function LoginButton({authenticator,returnTo='/admin'}){
    const search=typeof window!=='undefined'?(window.location?.search||''):'';
    const {isLocal,enterpriseError}=readAuthQueryParams(search);
    const isLoggingOut=Boolean(typeof window!=='undefined'&&window.__ldxEnterpriseLoggingOut);
    const shouldAutoRedirect=Boolean(authenticator?.options?.autoRedirect===true&&!isLocal&&!enterpriseError&&!isLoggingOut);
    React.useEffect(()=>{
      if(shouldAutoRedirect&&authenticator?.name){
        window.location.replace('/api/enterpriseAuth:start?'+new URLSearchParams({authenticator:authenticator.name,returnTo}));
      }
    },[shouldAutoRedirect,authenticator?.name,returnTo]);
    if(shouldAutoRedirect){
      return h(antd.Spin,{tip:'Đang chuyển tới cổng đăng nhập doanh nghiệp...'},h('div',{style:{height:80}}));
    }
    const isAutoMode=authenticator?.options?.autoRedirect===true;
    const button=isAutoMode
      ? h(antd.Button,{id:'ldx-keycloak-signin-btn',size:'small',type:'default',title:authenticator?.title||'Đăng nhập doanh nghiệp (Keycloak SSO)',style:{position:'fixed',right:20,bottom:20,zIndex:1000,borderRadius:999,padding:'0 14px',height:32,fontSize:13,fontWeight:500,boxShadow:'0 2px 8px rgba(15, 23, 42, 0.08)'},onClick:()=>window.location.assign('/api/enterpriseAuth:start?'+new URLSearchParams({authenticator:authenticator?.name||'',returnTo}))},'Keycloak')
      : h(antd.Button,{block:true,type:'primary',onClick:()=>window.location.assign('/api/enterpriseAuth:start?'+new URLSearchParams({authenticator:authenticator?.name||'',returnTo}))},authenticator?.title||'Đăng nhập doanh nghiệp (Keycloak SSO)');
    let alertMessage=null;
    if(enterpriseError==='verification_failed'){
      alertMessage='Không xác thực được tài khoản doanh nghiệp. Kiểm tra liên kết tài khoản hoặc thử lại.';
    }else if(enterpriseError==='idp_unavailable'){
      alertMessage='Cổng đăng nhập doanh nghiệp (Keycloak) hiện không khả dụng. Vui lòng đăng nhập bằng tài khoản Lattice nội bộ.';
    }else if(enterpriseError){
      alertMessage='Không thể đăng nhập qua SSO doanh nghiệp. Vui lòng thử lại hoặc đăng nhập bằng tài khoản Lattice nội bộ.';
    }
    return alertMessage?h(antd.Space,{direction:'vertical',style:{width:'100%'}},h(antd.Alert,{type:'error',message:alertMessage}),button):button;
  }
  function installSignOutWrapper(apiClient){
    const auth=apiClient?.auth;
    if(!auth||typeof auth.signOut!=='function'||auth.signOut[SIGN_OUT_WRAPPED])return;
    const enterpriseAuthNames=new Set();
    let listLoaded=false;
    let listPromise=null;
    const loadEnterpriseAuthNames=()=>{
      if(typeof apiClient?.request!=='function')return Promise.resolve();
      if(!listPromise){
        listPromise=Promise.resolve(apiClient.request({url:'authenticators:publicList',skipAuth:true,skipNotify:true})).then(r=>{
          listLoaded=true;
          const list=r?.data?.data;
          if(Array.isArray(list)){
            for(const item of list){
              if(item?.authType===TYPE&&item?.name)enterpriseAuthNames.add(item.name);
            }
          }
        }).catch(()=>{}).finally(()=>{listPromise=null;});
      }
      return listPromise;
    };
    loadEnterpriseAuthNames();
    const origSignOut=auth.signOut;
    const wrappedSignOut=async function(...args){
      const activeAuth=auth.getAuthenticator?.()||auth.authenticator;
      if(activeAuth&&!enterpriseAuthNames.size&&!listLoaded){
        await loadEnterpriseAuthNames();
      }
      const isEnterprise=Boolean(activeAuth&&(enterpriseAuthNames.has(activeAuth)||activeAuth==='native-keycloak'));
      let res;
      try{
        res=await origSignOut.apply(auth,args);
      }catch{
        auth.setToken?.(null);
        auth.setRole?.(null);
        auth.setAuthenticator?.(null);
        res={data:{data:{}}};
      }
      if(isEnterprise){
        const logoutUrl='/api/enterpriseAuth:logout?'+new URLSearchParams({authenticator:activeAuth});
        if(typeof window!=='undefined')window.__ldxEnterpriseLoggingOut=true;
        if(!res||typeof res!=='object')res={};
        if(!res.data||typeof res.data!=='object')res.data={};
        if(!res.data.data||typeof res.data.data!=='object')res.data.data={};
        res.data.data.redirect=logoutUrl;
        res.data.data.redirectUrl=logoutUrl;
        if(typeof window!=='undefined'&&window.location?.replace)window.location.replace(logoutUrl);
      }
      return res;
    };
    wrappedSignOut[SIGN_OUT_WRAPPED]=true;
    auth.signOut=wrappedSignOut;
  }
  function EnterpriseLoginBlock({title='Đăng nhập doanh nghiệp'}={}){
    const api=client.useAPIClient();
    const [providers,setProviders]=React.useState(null),[selected,setSelected]=React.useState(),[error,setError]=React.useState(false);
    React.useEffect(()=>{let active=true;api.request({url:'authenticators:publicList',skipAuth:true}).then(r=>{if(active){const list=r.data.data.filter(x=>x.authType===TYPE);setProviders(list);setSelected(list[0]?.name);}}).catch(()=>{if(active)setError(true);});return()=>{active=false;};},[api]);
    if(error)return h(antd.Alert,{type:'error',message:'Không tải được phương thức đăng nhập.'});
    if(!providers)return h(antd.Spin);
    if(!providers.length)return h(antd.Alert,{type:'info',message:'Quản trị viên cần bật Enterprise login trong Authentication.'});
    return h(antd.Space,{direction:'vertical',style:{width:'100%'}},h(antd.Typography.Title,{level:5},title),h(antd.Typography.Text,null,'Sử dụng tài khoản doanh nghiệp để vào hệ thống.'),providers.length>1?h(antd.Select,{value:selected,onChange:setSelected,style:{width:'100%'},options:providers.map(p=>({value:p.name,label:p.title||p.name}))}):null,h(LoginButton,{authenticator:providers.find(p=>p.name===selected)||providers[0]}));
  }
  function EnterpriseLoginInitializer(){
    const item=client.useSchemaInitializerItem(),{insert}=client.useSchemaInitializer();
    return h(client.SchemaInitializerItem,{...item,onClick:()=>insert({type:'void','x-settings':'blockSettings:enterpriseLogin','x-decorator':'CardItem','x-component':'EnterpriseLoginBlock'})});
  }
  function Callback(){
    const api=client.useAPIClient(),[failed,setFailed]=React.useState(false);
    const once=React.useRef(false);
    React.useEffect(()=>{
      if(once.current)return;once.current=true;
      const ticket=new URLSearchParams(window.location.search).get('ticket');
      window.history.replaceState(null,'','/enterprise-login');
      api.request({url:'enterpriseAuth:finish',method:'post',data:{ticket},skipAuth:true,skipNotify:true}).then(r=>{
        const data=r.data.data;api.auth.setToken(data.token);api.auth.setAuthenticator(data.authenticator);api.auth.setRole(null);
        window.location.replace(data.returnTo);
      }).catch(()=>setFailed(true));
    },[api]);
    return h('div',{style:{maxWidth:440,margin:'100px auto'}},failed?h(antd.Result,{status:'error',title:'Không thể hoàn tất đăng nhập',subTitle:'Phiên xác thực đã hết hạn hoặc tài khoản chưa được liên kết.',extra:h(antd.Button,{href:'/signin'},'Về trang đăng nhập')}):h(antd.Spin,{tip:'Đang xác thực tài khoản doanh nghiệp...'},h('div',{style:{height:80}})));
  }
  function AdminSettings(){
    return h(antd.Alert,{type:'info',showIcon:true,message:'Kết nối Keycloak native',description:'Issuer, Client ID và callback do cấu hình triển khai quản lý. Liên kết subject với tài khoản có sẵn tại Enterprise identity mappings. Không tự tạo người dùng hoặc cấp quyền khi đăng nhập.'});
  }
  function MappingSettings(){
    const api=client.useAPIClient(),[form]=antd.Form.useForm(),[configuration,setConfiguration]=React.useState(),[mappings,setMappings]=React.useState([]),[targets,setTargets]=React.useState({authenticators:[],users:[]}),[loadingMappings,setLoadingMappings]=React.useState(false),[unlinkingKey,setUnlinkingKey]=React.useState(null),[linking,setLinking]=React.useState(false),[status,setStatus]=React.useState();
    const loadMappings=React.useCallback(async()=>{
      setLoadingMappings(true);
      try{
        const r=await api.request({url:'enterpriseAuth:listMappings',skipNotify:true});
        setMappings(r.data.data?.items||[]);
      }catch{
        setStatus({type:'error',message:'Không thể tải danh sách liên kết danh tính.'});
      }finally{
        setLoadingMappings(false);
      }
    },[api]);
    React.useEffect(()=>{
      api.request({url:'enterpriseAuth:configuration',skipNotify:true}).then(r=>{
        const cfg=r.data?.data||r.data;
        setConfiguration(cfg);
      }).catch(err=>{
        const code=err?.response?.status||err?.status;
        setStatus({type:'error',message:code===403?'Chỉ quản trị viên root được cấu hình. Kiểm tra cấu hình triển khai.':'Không thể tải cấu hình SSO doanh nghiệp.'});
      });
      api.request({url:'enterpriseAuth:listLinkTargets',skipNotify:true}).then(r=>{
        const data=r.data?.data||r.data;
        if(data&&(Array.isArray(data.authenticators)||Array.isArray(data.users))){
          setTargets({authenticators:Array.isArray(data.authenticators)?data.authenticators:[],users:Array.isArray(data.users)?data.users:[]});
          const firstAuth=data.authenticators?.find(a=>a.enabled!==false)||data.authenticators?.[0];
          if(firstAuth?.name&&typeof form.getFieldValue==='function'&&!form.getFieldValue('authenticator')){
            form.setFieldsValue?.({authenticator:firstAuth.name});
          }
        }
      }).catch(()=>{});
      loadMappings();
    },[api,loadMappings,form]);
    const handleUnlink=async(row)=>{
      const rowKey=`${row.authenticator}:${row.subject}:${row.userId}`;
      setUnlinkingKey(rowKey);
      try{
        await api.request({url:'enterpriseAuth:unlink',method:'post',data:{authenticator:row.authenticator,subject:row.subject,userId:row.userId},skipNotify:true});
        setStatus({type:'success',message:`Đã gỡ liên kết ${row.subject} khỏi user #${row.userId} và thu hồi phiên hiện tại.`});
        await loadMappings();
      }catch{
        setStatus({type:'error',message:'Không thể gỡ liên kết tài khoản.'});
      }finally{
        setUnlinkingKey(null);
      }
    };
    const info=configuration?h(antd.Descriptions,{column:1,items:Object.entries(configuration).filter(([k])=>k!=='warning'&&k!=='configured').map(([key,value])=>({key,label:key,children:value??'—'}))}):null;
    const configWarning=configuration&&configuration.configured===false?h(antd.Alert,{type:'warning',showIcon:true,message:'Cấu hình SSO doanh nghiệp chưa sẵn sàng hoặc không khớp môi trường',description:configuration.warning||'Kiểm tra DX_NATIVE_AUTH_ISSUER / DX_NATIVE_AUTH_INTERNAL_ISSUER.'}):null;
    const mappingTable=h(antd.Table,{
      rowKey:r=>`${r.authenticator}:${r.subject}:${r.userId}`,
      size:'small',
      loading:loadingMappings,
      pagination:false,
      dataSource:mappings,
      locale:{emptyText:'Chưa có liên kết danh tính doanh nghiệp nào.'},
      columns:[
        {title:'Authenticator',dataIndex:'authenticator'},
        {title:'Subject (Keycloak)',dataIndex:'subject'},
        {title:'User / Nhân viên',key:'userDisplay',render:(_v,row)=>{
          const label=[row.employeeName,row.username,row.email].filter(Boolean).join(' · ');
          return label?`${label} (#${row.userId})`:`#${row.userId}`;
        }},
        {title:'Tổ chức',dataIndex:'organizationId',render:v=>v||'—'},
        {title:'Issuer',dataIndex:'issuer'},
        {title:'Thao tác',key:'action',render:(_v,row)=>{
          const rowKey=`${row.authenticator}:${row.subject}:${row.userId}`;
          const isUnlinking=unlinkingKey===rowKey;
          return h(antd.Popconfirm,{
            title:'Xác nhận gỡ liên kết?',
            description:`Gỡ liên kết ${row.subject} khỏi user #${row.userId} và thu hồi phiên hiện tại?`,
            okText:'Gỡ liên kết',
            cancelText:'Hủy',
            okButtonProps:{danger:true,loading:isUnlinking},
            onConfirm:()=>handleUnlink(row),
          },h(antd.Button,{danger:true,size:'small',loading:isUnlinking,disabled:Boolean(unlinkingKey)&&!isUnlinking},'Gỡ liên kết'));
        }},
      ],
    });
    const authOptions=targets.authenticators.map(a=>({value:a.name,label:`${a.title||a.name} (${a.name})${a.enabled===false?' [Tạm tắt]':''}`}));
    const userOptions=targets.users.map(u=>{
      const name=u.employeeName||u.nickname||u.username||`User #${u.id}`;
      const meta=[u.email||u.username,u.employeeCode,u.organizationId].filter(Boolean).join(' · ');
      return {value:String(u.id),label:meta?`${name} (${meta}) — #${u.id}`:`${name} (#${u.id})`};
    });
    const renderControl=(name,placeholder)=>{
      if(name==='authenticator'&&authOptions.length>0){
        return h(antd.Select,{placeholder,options:authOptions,showSearch:true,optionFilterProp:'label'});
      }
      if(name==='userId'&&userOptions.length>0){
        return h(antd.Select,{placeholder,options:userOptions,showSearch:true,optionFilterProp:'label'});
      }
      return h(antd.Input,{placeholder});
    };
    const linkFields=[
      {name:'authenticator',label:'Tên authenticator',placeholder:'native-keycloak',rules:[{required:true,message:'Vui lòng chọn hoặc nhập tên authenticator.'}]},
      {name:'subject',label:'Keycloak user ID (subject)',placeholder:'UUID người dùng Keycloak',rules:[{required:true,message:'Vui lòng nhập Keycloak user ID (subject).'}]},
      {name:'userId',label:'Người dùng / Nhân viên nội bộ',placeholder:'Chọn tài khoản đã có nhân viên',rules:[{required:true,message:'Vui lòng chọn hoặc nhập NocoBase user ID.'},{pattern:/^\d+$/,message:'User ID phải là số nguyên dương.'}]},
    ];
    return h(antd.Space,{direction:'vertical',style:{padding:24,maxWidth:980,width:'100%'}},h(antd.Typography.Title,{level:4},'Enterprise identity mappings'),h(AdminSettings),configWarning,info,status?h(antd.Alert,status):null,mappingTable,h(antd.Form,{form,layout:'vertical',onFinish:async values=>{
      setLinking(true);
      try{
        await api.request({url:'enterpriseAuth:link',method:'post',data:values,skipNotify:true});
        form.resetFields();
        setStatus({type:'success',message:'Đã liên kết tài khoản. Quyền và đơn vị giữ theo NocoBase.'});
        await loadMappings();
      }catch(err){
        const msg=err?.response?.data?.errors?.[0]?.message||err?.message;
        setStatus({type:'error',message:msg||'Không thể liên kết. Kiểm tra subject, user ID, nhân viên đang hoạt động hoặc mapping đã tồn tại.'});
      }finally{
        setLinking(false);
      }
    }},...linkFields.map(({name,label,placeholder,rules})=>h(antd.Form.Item,{key:name,name,label,rules},renderControl(name,placeholder))),h(antd.Button,{type:'primary',htmlType:'submit',loading:linking,disabled:linking},'Liên kết tài khoản')));
  }
  class EnterpriseLoginClient extends client.Plugin{
    async load(){
      const auth=this.app.pm.get(authModule.default||authModule.PluginAuthClient);
      if(!auth?.registerType)throw Error('Enterprise login requires the native Authentication plugin.');
      auth.registerType(TYPE,{components:{SignInButton:LoginButton,AdminSettingsForm:AdminSettings}});
      installSignOutWrapper(this.app.apiClient);
      this.app.schemaSettingsManager.add(new client.SchemaSettings({name:'blockSettings:enterpriseLogin',items:[{name:'title',Component:client.SchemaSettingsBlockTitleItem},{name:'remove',type:'remove',componentProps:{removeParentsIfNoChildren:true,breakRemoveOn:{'x-component':'Grid'}}}]}));
      this.app.addComponents({EnterpriseLoginBlock,EnterpriseLoginInitializer});
      this.app.router.add('enterprise-login',{path:'/enterprise-login',Component:Callback,skipAuthCheck:true});
      this.app.pluginSettingsManager.add('auth.enterprise-mappings',{title:'Enterprise identity mappings',icon:'LinkOutlined',Component:MappingSettings,aclSnippet:'pm.auth.authenticators',sort:20});
      for(const name of ['page:addBlock','RecordBlockInitializers'])this.app.schemaInitializerManager.get(name)?.add('otherBlocks.enterpriseLogin',{type:'item',title:'Enterprise login',Component:EnterpriseLoginInitializer});
    }
  }
  return {__esModule:true,default:EnterpriseLoginClient};
});
